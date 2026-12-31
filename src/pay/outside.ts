import { money } from "../loads/model.js";

/** What is wrong with an amount paid, against what the chosen expenses come to; empty when they agree. */
export function mismatch(paid: number, chosen: number): string {
  const cents = Math.round(paid * 100) - Math.round(chosen * 100);
  if (!cents) return "";
  return `Selected expenses come to ${money(chosen)}, ${money(Math.abs(cents) / 100)} ${cents > 0 ? "less" : "more"} than was paid.`;
}

/** A reference that is a web address, to open; anything else is shown as it was typed. */
export function webLink(reference: string | null | undefined): { href: string; host: string } | undefined {
  if (!reference || !/^https?:\/\/\S+$/i.test(reference.trim())) return undefined;
  try {
    const { href, host } = new URL(reference.trim());
    return { href, host };
  } catch {
    return undefined;
  }
}
