import type { Stop } from "./model.js";
import { useOwnTrips } from "./queries.js";

type Facility = NonNullable<Stop["facility"]>;

export const phone = (number: string): string => `tel:${number.replace(/[^+\d]/g, "")}`;

export const streetOf = ({ address }: Facility): string =>
  [
    address.line1,
    address.line2,
    `${address.city}, ${address.state}${address.postalCode ? ` ${address.postalCode}` : ""}`,
  ]
    .filter(Boolean)
    .join(", ");

/** Opens an address in the maps app of the phone or computer it is read on. */
export function mapsLink(facility: Facility, agent = navigator.userAgent): string {
  const { address, lat, lng } = facility;
  const words = encodeURIComponent(
    [address.line1, address.city, address.state, address.postalCode, address.country]
      .filter(Boolean)
      .join(", "),
  );
  if (/iPhone|iPad|Macintosh/.test(agent)) return `https://maps.apple.com/?q=${words}`;
  if (/Android/.test(agent)) return `geo:${lat ?? 0},${lng ?? 0}?q=${words}`;
  return `https://www.google.com/maps/search/?api=1&query=${words}`;
}

/** What the person driving there needs: the address, how to get in and who to call. The office has it folded. */
export function Site({ stop }: { stop: Stop }) {
  const own = useOwnTrips();
  const { facility } = stop;
  if (!facility || stop.skipped || stop.actualDeparture) return null;
  const says = (
    <>
      <p>
        <a href={mapsLink(facility)} target="_blank" rel="noreferrer">
          {streetOf(facility)}
        </a>
      </p>
      {facility.driverInstructions && <p className="notes">{facility.driverInstructions}</p>}
      {facility.contacts.map(({ name, role, phone: number }) => (
        <p key={`${name} ${number}`}>
          {[name, role].filter(Boolean).join(", ")} <a href={phone(number)}>{number}</a>
        </p>
      ))}
    </>
  );
  if (own) return <div className="site">{says}</div>;
  return (
    <details className="site">
      <summary>
        Address{(facility.driverInstructions || facility.contacts.length > 0) && " and check-in"}
      </summary>
      {says}
    </details>
  );
}
