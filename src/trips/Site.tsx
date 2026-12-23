import { dial } from "../ui/phone.js";
import type { Stop } from "./model.js";

type Facility = Pick<NonNullable<Stop["facility"]>, "address" | "lat" | "lng">;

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

/** Opens a spot in the maps app of the phone or computer it is read on. */
export function pointLink({ lat, lng }: { lat: number; lng: number }, agent = navigator.userAgent): string {
  const at = `${lat},${lng}`;
  if (/iPhone|iPad|Macintosh/.test(agent)) return `https://maps.apple.com/?ll=${at}&q=${at}`;
  if (/Android/.test(agent)) return `geo:${at}?q=${at}`;
  return `https://www.google.com/maps/search/?api=1&query=${at}`;
}

/** What the person driving there needs: the address, how to get in and who to call. */
export function Site({ stop }: { stop: Stop }) {
  const { facility } = stop;
  if (!facility) return null;
  return (
    <div className="site">
      <p>
        <a href={mapsLink(facility)} target="_blank" rel="noreferrer">
          {streetOf(facility)}
        </a>
      </p>
      {facility.driverInstructions && <p className="notes">{facility.driverInstructions}</p>}
      {facility.contacts.map(({ name, role, phone: number }) => (
        <p key={`${name} ${number}`}>
          {[name, role].filter(Boolean).join(", ")} <a href={dial(number)}>{number}</a>
        </p>
      ))}
    </div>
  );
}
