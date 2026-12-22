export interface Position {
  lat: number;
  lng: number;
}

/** Miles between two places as the crow flies. */
export function straightMiles(a: Position, b: Position): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 7918 * Math.asin(Math.sqrt(h));
}
