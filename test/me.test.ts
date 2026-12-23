import { expect, it } from "vitest";
import { ending, ownGroups, type PermitBook, shelves } from "../src/me/model.js";

it("puts the truck's papers first and the company's last", () => {
  const paper = (id: string, kind: string, holder: string | null, label: string) => ({
    id,
    holder: { kind, id: holder, label },
  });
  const book = {
    items: [
      paper("a", "company", null, "Company"),
      paper("b", "driver", "d1", "Marcus"),
      paper("c", "trailer", "t10", "Trailer 10"),
      paper("d", "trailer", "t9", "Trailer 9"),
      paper("e", "truck", "k1", "Truck 12"),
      paper("f", "truck", "k1", "Truck 12"),
    ],
  } as unknown as PermitBook;
  expect(shelves(book).map(({ title, items }) => [title, items.map(({ id }) => id).join("")])).toEqual([
    ["Truck 12", "ef"],
    ["Trailer 9", "d"],
    ["Trailer 10", "c"],
    ["Driver", "b"],
    ["Company", "a"],
  ]);
});

it("offers a driver only the boxes that are theirs to change", () => {
  const names = ownGroups(["phone", "emergencyContact"]).map(({ title, boxes }) => [
    title,
    boxes.map(({ name }) => name),
  ]);
  expect(names).toEqual([
    ["Contact", ["phone"]],
    [
      "Emergency contact",
      ["emergencyContact.name", "emergencyContact.phone", "emergencyContact.relationship"],
    ],
  ]);
});

it("names a file by what it is, and never as a page a browser would run", () => {
  expect(ending("application/pdf")).toBe("pdf");
  expect(ending("image/jpeg; q=1")).toBe("jpg");
  expect(ending("text/html")).toBe("bin");
  expect(ending(null)).toBe("bin");
});
