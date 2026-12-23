import type { Result } from "@olliefms/sdk";
import { FORMS, type Group } from "../fleet/model.js";

export type PermitBook = Result<"me.permitBook">;
export type BookItem = PermitBook["items"][number];
/** Reading it says which fields are the driver's to change too, which the server's description of it leaves out. */
export type OwnDriver = Result<"drivers.declare">;

/** What to show at an inspection, under whose it is: the truck first, as an officer asks. */
export function shelves({ items }: PermitBook): { title: string; items: BookItem[] }[] {
  const order: BookItem["holder"]["kind"][] = ["truck", "trailer", "driver", "company"];
  const by = new Map<string, { title: string; at: number; items: BookItem[] }>();
  for (const item of items) {
    const { kind, id, label } = item.holder;
    const key = `${kind} ${id}`;
    const shelf = by.get(key) ?? {
      title: kind === "company" ? "Company" : kind === "driver" ? "Driver" : label,
      at: order.indexOf(kind),
      items: [],
    };
    shelf.items.push(item);
    by.set(key, shelf);
  }
  return [...by.values()].sort(
    (a, b) => a.at - b.at || a.title.localeCompare(b.title, "en", { numeric: true }),
  );
}

/** The boxes a driver may change on their own record: those the server names. */
export function ownGroups(fields: OwnDriver["editableFields"]): Group[] {
  const mine = new Set<string>(fields);
  return FORMS.driver
    .map(({ title, boxes }, i) => ({
      title: i === 0 ? "Contact" : title,
      boxes: boxes.filter(({ name }) => mine.has(name.split(".")[0] ?? "")),
    }))
    .filter(({ boxes }) => boxes.length);
}

/** Whether somebody else changed one of the fields sent, since the form was opened. */
export const clashes = (theirs: Record<string, unknown>, body: Record<string, unknown>): boolean =>
  Object.keys(theirs).some((name) => name in body);

const ENDINGS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/tiff": "tif",
};
export const ending = (type: string | null): string => ENDINGS[type?.split(";")[0]?.trim() ?? ""] ?? "bin";
