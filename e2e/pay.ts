import { day, equipment } from "./fleet.js";
import { meanwhile } from "./people.js";

/** Each week, and the latest one ended yesterday and is paid today. */
const WEEKLY = { frequency: "weekly", anchor: day(-7), payDayOffsetDays: 1 };

/** A terminal that pays on a schedule of its own, so that no other test's reaches its drivers. */
export const terminal = (more: object = {}) =>
  meanwhile("POST", "terminals", {
    name: `Yard ${crypto.randomUUID().slice(0, 6)}`,
    timezone: "Etc/UTC",
    ...more,
  });

/** A driver with one trip of 453 loaded miles driven two days ago, and rates to be paid by if any are given. */
export async function drove(payRates?: object, more: { driver?: object; trip?: object; team?: string } = {}) {
  const { id: terminalId } = await terminal({ paySchedule: WEEKLY });
  const made = await equipment({
    driver: { terminalId, ...more.driver, ...(payRates ? { payRates } : {}) },
  });
  const { tag, truck, driver } = made;
  const place = (name: string) =>
    meanwhile("POST", "facilities", {
      name: `${name} ${tag}`,
      address: { line1: "1 Dock Road", city: "Dallas", state: "TX" },
      timezone: "America/Chicago",
    });
  const [from, to, customer] = await Promise.all([
    place("Northgate"),
    place("River Market"),
    meanwhile("POST", "customers", { name: `Foods ${tag}` }),
  ]);
  const load = await meanwhile("POST", "loads", {
    loadNumber: `LD-${tag}`,
    customerId: customer.id,
    rateItems: [{ type: "linehaul", amount: 2000 }],
    stops: [
      {
        type: "pickup",
        facilityId: from.id,
        appointmentKind: "appointment",
        appointmentStart: `${day(-2)}T05:00`,
      },
      {
        type: "delivery",
        facilityId: to.id,
        appointmentKind: "appointment",
        appointmentStart: `${day(-2)}T07:00`,
      },
    ],
  });
  // A trip takes its truck's crew when no driver is named.
  if (more.team) await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id, more.team] });
  const trip = await meanwhile("POST", "trips", {
    tripNumber: `TR-${tag}`,
    truckId: truck.id,
    ...(more.team ? {} : { driverId: driver.id }),
    loadedMiles: 453,
    deadheadMiles: 0,
    stops: load.stops.map(({ id }: { id: string }) => ({ loadStopId: id })),
    ...more.trip,
  });
  await meanwhile("PUT", `trips/${trip.id}/dispatch`);
  for (const [i, stop] of trip.stops.entries())
    await meanwhile("PATCH", `trips/${trip.id}/stops/${stop.id}`, {
      actualArrival: `${day(-2)}T${10 + i * 2}:00:00Z`,
      actualDeparture: `${day(-2)}T${11 + i * 2}:00:00Z`,
    });
  await meanwhile("PUT", `trips/${trip.id}/completion`);
  return { tag, truck, driver, trip, load };
}
/** What a trip needs to be paid by the mile, at 60 cents. */
export const BY_THE_MILE = {
  loadedRatePerMile: 0.6,
  deadheadRatePerMile: 0.5,
  extraStopFee: 0,
  detentionRatePerHour: 0,
  freeDwellMinutes: 120,
  lateGraceMinutes: 15,
};
