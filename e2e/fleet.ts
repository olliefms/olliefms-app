import { meanwhile } from "./people.js";

/** A day so many from today, on the clock the tests' server and browsers share. */
export const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** A truck, a trailer and a driver of a test's own. */
export async function equipment(more: { truck?: object; trailer?: object; driver?: object } = {}) {
  const tag = crypto.randomUUID().slice(0, 6);
  const [truck, trailer, driver] = await Promise.all([
    meanwhile("POST", "trucks", { unitNumber: `9-${tag}`, ...more.truck }),
    meanwhile("POST", "trailers", { unitNumber: `53-${tag}`, type: "dry_van", ...more.trailer }),
    meanwhile("POST", "drivers", { name: `Ruben Ortega ${tag}`, ...more.driver }),
  ]);
  return { tag, truck, trailer, driver };
}
