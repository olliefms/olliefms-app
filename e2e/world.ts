import { clientCredentials, createClient, type OllieClient } from "@olliefms/sdk";

const MINUTE = 60_000;
/** A moment so many hours from now, in UTC. */
export const at = (hours: number) => new Date(Date.now() + hours * 60 * MINUTE).toISOString();

export interface World {
  /** Ends every name and number of this world, so tests can run side by side in one database. */
  tag: string;
  trips: Record<"late" | "loading" | "waiting" | "rolling" | "shop" | "next", string>;
  loads: Record<"late" | "uncovered" | "delivered", string>;
  customer: string;
  /** Marcus, who drives the late trip. */
  driver: string;
  /** Has the late trip's truck seen now. */
  seenNow: () => Promise<unknown>;
  /** Has a truck seen in one place for so many hours, until now. */
  parked: (truckId: string, hours: number) => Promise<unknown>;
  /** Has any truck seen somewhere two minutes ago. */
  seenAt: (truckId: string, lat: number, lng: number) => Promise<unknown>;
}

const PLACES = {
  dallas: ["Northgate Dallas", "Dallas", "TX", 32.86, -96.93],
  texarkana: ["Texarkana Truck Stop", "Texarkana", "AR", 33.44, -94.04],
  memphis: ["Northgate Memphis", "Memphis", "TN", 35.07, -90.05],
  wichita: ["Halvorsen Grain", "Wichita", "KS", 37.69, -97.34],
  kansasCity: ["River Market Foods", "Kansas City", "MO", 39.11, -94.58],
  fortWorth: ["Alliance Yard", "Fort Worth", "TX", 32.97, -97.31],
  amarillo: ["Panhandle Supply", "Amarillo", "TX", 35.19, -101.83],
  tireShop: ["Lone Star Tire", "Dallas", "TX", 32.78, -96.85],
} as const;

/** A small fleet part-way through its day, made through the API as an office would. */
export async function makeWorld(baseUrl: string, ownerToken: string): Promise<World> {
  const tag = crypto.randomUUID().slice(0, 8);
  const owner: OllieClient = createClient({ baseUrl, auth: ownerToken });
  type CallInput = Parameters<OllieClient["transport"]["call"]>[1];
  type Body<K extends string> = Record<K, unknown> & Record<string, unknown>;
  const call = (id: Parameters<OllieClient["transport"]["call"]>[0], input: CallInput) =>
    owner.transport.call(id, input) as unknown as Promise<{ id: string } & Record<string, never>>;

  const facility: Record<string, string> = {};
  await Promise.all(
    Object.entries(PLACES).map(async ([key, [name, city, state, lat, lng]]) => {
      const made = await call("facilities.create", {
        body: { name: `${name} ${tag}`, address: { line1: "1 Dock Road", city, state }, lat, lng },
      });
      facility[key] = made.id;
    }),
  );
  const customer = await call("customers.create", {
    body: { name: `Northgate Foods ${tag}`, paymentTermsDays: 30, requiredDocuments: ["pod"] },
  });

  const crew = async (unit: string, name: string, driveHours: number) => {
    const driver = await call("drivers.create", {
      body: {
        name: `${name} ${tag}`,
        phone: "555-0100",
        licenseExpiresOn: "2099-01-01",
        medicalCardExpiresOn: "2099-01-01",
      },
    });
    const truck = await call("trucks.create", { body: { unitNumber: `${unit}-${tag}` } });
    await call("hos.hours.create", {
      body: {
        driverId: driver.id,
        status: "on_duty",
        driveMinutes: driveHours * 60,
        windowMinutes: Math.min(14, driveHours + 2) * 60,
        cycleMinutes: 31 * 60,
      },
    });
    return { driverId: driver.id, truckId: truck.id };
  };
  const [marcus, priya, luis, dana, grace] = await Promise.all([
    crew("114", "Marcus Bell", 4),
    crew("107", "Priya Nair", 8),
    crew("130", "Luis Moreno", 11),
    crew("118", "Dana Whitlock", 5),
    crew("112", "Grace Kim", 11),
  ]);

  const loads: Record<string, string> = {};
  /** A load with one pickup and one delivery; gives its planned stops' ids. */
  const load = async (number: string, from: string, to: string, pickup: number, delivery: number) => {
    const made = (await call("loads.create", {
      body: {
        loadNumber: `L-${number}-${tag}`,
        customerId: customer.id,
        commodity: "Frozen vegetables",
        specialInstructions: "Keep at 34°F",
        rateItems: [{ type: "linehaul", amount: 2345 }],
        stops: [
          { type: "pickup", facilityId: facility[from], appointmentStart: at(pickup) },
          { type: "delivery", facilityId: facility[to], appointmentStart: at(delivery), notes: "Slow dock" },
        ],
      },
    })) as unknown as { id: string; stops: { id: string }[] };
    loads[number] = made.id;
    return made.stops.map((stop) => ({ loadStopId: stop.id }));
  };
  const trip = async (number: string, body: Body<"stops">) =>
    (await call("trips.create", { body: { tripNumber: `T-${number}-${tag}`, ...body } })).id;
  const dispatch = (id: string) => call("trips.dispatch", { path: { id } });
  const stopsOf = async (id: string) => (await owner.trips.stops(id)).items;
  const setStop = (id: string, stopId: string, body: Record<string, unknown>) =>
    call("trips.updateStop", { path: { id, stopId }, body });

  const [pickup1, delivery1] = await load("10482", "dallas", "memphis", -6, 1);
  const late = await trip("2291", {
    ...marcus,
    loadedMiles: 453,
    deadheadMiles: 40,
    stops: [pickup1, { kind: "fuel", facilityId: facility.texarkana }, delivery1],
  });
  const waiting = await trip("2299", {
    ...luis,
    loadedMiles: 365,
    stops: await load("10495", "fortWorth", "amarillo", 3, 16),
  });
  const loading = await trip("2296", {
    ...priya,
    loadedMiles: 200,
    stops: await load("10490", "wichita", "kansasCity", -2.5, 6),
  });
  const rolling = await trip("2294", {
    ...dana,
    loadedMiles: 365,
    stops: await load("10485", "dallas", "amarillo", -4, 5),
  });
  const shop = await trip("2302", {
    ...grace,
    deadheadMiles: 12,
    stops: [
      {
        kind: "maintenance",
        facilityId: facility.tireShop,
        label: "Eight drive tires",
        appointmentStart: at(20),
      },
    ],
  });
  const next = await trip("2305", {
    ...marcus,
    previousTripId: late,
    loadedMiles: 453,
    stops: await load("10503", "memphis", "dallas", 22, 31),
  });
  await Promise.all([late, loading, rolling].map(dispatch));

  const [p1, fuel, d1] = await stopsOf(late);
  if (p1 && fuel && d1) {
    await setStop(late, p1.id, { actualArrival: at(-6), actualDeparture: at(-5) });
    await setStop(late, fuel.id, { actualArrival: at(-2.5), actualDeparture: at(-2.2) });
    await setStop(late, d1.id, { eta: at(1 + 35 / 60) });
  }
  const [p2, d2] = await stopsOf(loading);
  if (p2 && d2) {
    await setStop(loading, p2.id, { actualArrival: at(-2.6) });
    await setStop(loading, d2.id, { eta: at(5) });
  }
  const [p3, d3] = await stopsOf(rolling);
  if (p3 && d3) {
    await setStop(rolling, p3.id, { actualArrival: at(-4.2), actualDeparture: at(-3.5) });
    await setStop(rolling, d3.id, { eta: at(3) });
  }

  // Nobody carries this one yet, and Grace is free nearby until her shop visit.
  await load("10499", "dallas", "fortWorth", 5, 8);
  // Delivered yesterday, with no proof of it.
  const done = await trip("2288", { ...grace, stops: await load("10478", "fortWorth", "dallas", -30, -26) });
  await dispatch(done);
  for (const [i, stop] of (await stopsOf(done)).entries())
    await setStop(done, stop.id, { actualArrival: at(-30 + i * 4), actualDeparture: at(-29 + i * 4) });

  // Positions come from a telematics service, as only one of those may send another truck's.
  const service = (await call("idp.clients.create", {
    body: { kind: "service", name: `Telematics ${tag}`, scopes: ["olliefms:positions:write"] },
  })) as unknown as { client: { clientId: string }; clientSecret: string };
  const telematics = createClient({
    baseUrl,
    auth: clientCredentials({
      server: baseUrl,
      clientId: service.client.clientId,
      clientSecret: service.clientSecret,
    }),
  });
  const seen = (truckId: string, hours: number, lat: number, lng: number, speedMph: number) => ({
    truckId,
    recordedAt: at(hours),
    lat,
    lng,
    speedMph,
    headingDegrees: 60,
  });
  await telematics.positions.send({
    positions: [
      seen(marcus.truckId, -5, 32.87, -96.9, 60),
      seen(marcus.truckId, -4, 33.15, -95.6, 62),
      seen(marcus.truckId, -2.3, 33.44, -94.04, 0),
      seen(marcus.truckId, -1, 34.0, -93.1, 61),
      seen(marcus.truckId, -0.03, 34.36, -92.81, 64),
      seen(priya.truckId, -0.05, 37.69, -97.34, 0),
      seen(luis.truckId, -0.1, 32.98, -97.3, 0),
      seen(dana.truckId, -0.05, 34.2, -99.9, 63),
      seen(grace.truckId, -0.2, 32.8, -96.8, 0),
    ],
  });
  return {
    seenNow: () => telematics.positions.send({ positions: [seen(marcus.truckId, 0, 34.36, -92.81, 64)] }),
    // Every half hour in one place, as a tablet off its charger says it.
    parked: (truckId, hours) =>
      telematics.positions.send({
        positions: Array.from({ length: hours * 2 + 1 }, (_, i) =>
          seen(truckId, -i / 2 - 1 / 60, 35.2, -101.7, 0),
        ),
      }),
    seenAt: (truckId, lat, lng) =>
      telematics.positions.send({ positions: [seen(truckId, -1 / 30, lat, lng, 0)] }),
    tag,
    trips: { late, loading, waiting, rolling, shop, next },
    loads: { late: loads["10482"] ?? "", uncovered: loads["10499"] ?? "", delivered: loads["10478"] ?? "" },
    driver: marcus.driverId,
    customer: customer.id,
  };
}
