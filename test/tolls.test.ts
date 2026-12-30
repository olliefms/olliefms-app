import { describe, expect, it } from "vitest";
import {
  type Chosen,
  choose,
  chosenFrom,
  columnsOf,
  firstRows,
  guess,
  headingsOf,
} from "../src/tolls/file.js";
import {
  fitting,
  holds,
  leftSays,
  moved,
  plazaSays,
  readBy,
  type Span,
  spanAt,
  type Toll,
  type TollGroup,
  tagKey,
  tollSays,
} from "../src/tolls/model.js";

const toll = (more: Partial<Toll> = {}) =>
  ({
    kind: "toll",
    entryPlaza: null,
    exitPlaza: "Carlisle",
    tagNumber: "00123",
    plate: null,
    plateState: null,
    unitNumber: null,
    truckId: "t1",
    trailerId: null,
    expenseId: null,
    review: null,
    flags: [],
    ...more,
  }) as unknown as Toll;

describe("a toll company's file", () => {
  it("is read with quotes, a byte order mark and its own separator", () => {
    expect(firstRows('\ufeffDate,Plaza\r\n1/2/2026,"Gate ""4"", West"\r\n\r\n')).toEqual([
      ["Date", "Plaza"],
      ["1/2/2026", 'Gate "4", West'],
    ]);
    expect(firstRows("Date;Amount\n2.1.2026;5,25")).toEqual([
      ["Date", "Amount"],
      ["2.1.2026", "5,25"],
    ]);
  });

  it("has its headings found under a title, and its columns guessed once each", () => {
    const found = headingsOf([
      ["Statement 12"],
      ["Transaction Date", "Tag/Plate Number", "Agency", "Exit Plaza", "Toll Amount"],
      ["1/2/2026", "00123", "PTC", "Carlisle", "62.40"],
    ]);
    expect(found.named).toBe(true);
    expect(found.headings[3]).toEqual({
      value: "Exit Plaza",
      name: "Exit Plaza",
      label: "Exit Plaza (Carlisle)",
    });
    const chosen = guess(found);
    expect(chosen).toMatchObject({ date: "0", tag: "1", agency: "2", exitPlaza: "3", amount: "4" });
    expect(new Set(Object.values(chosen)).size).toBe(Object.values(chosen).length);
    expect(chosenFrom(columnsOf(chosen, found.headings), found.headings)).toEqual(chosen);
  });

  it("goes by numbers without headings, or with two alike", () => {
    const bare = headingsOf([["1/2/2026", "00123", "5.25"]]);
    expect(bare.named).toBe(false);
    expect(guess(bare)).toEqual({});
    expect(columnsOf({ date: "0", amount: "2" }, bare.headings)).toEqual({ date: 1, amount: 3 });
    const twice = headingsOf([
      ["Date", "Plaza", "Plaza", "Amount"],
      ["1/2/2026", "A", "B", "5.25"],
    ]);
    expect(columnsOf({ date: "0", exitPlaza: "2" }, twice.headings)).toEqual({ date: 1, exitPlaza: 3 });
    expect(columnsOf({ date: "0", amount: "3" }, twice.headings)).toEqual({ date: "Date", amount: "Amount" });
  });
});

describe("the columns of a file", () => {
  const read = (...rows: string[]) => headingsOf(firstRows(rows.join("\n")));
  const names = (found: ReturnType<typeof headingsOf>, chosen: Chosen) =>
    Object.fromEntries(Object.entries(chosen).map(([k, at]) => [k, found.headings[Number(at)]?.name]));

  it("are the ones the server takes, those without a box included", () => {
    const found = read(
      "Entry Date/Time,Entry Plaza,Exit Date/Time,Exit Plaza,Transponder Number,Plate State,License Plate,Latitude,Longitude,Fee Amount,Toll Amount",
      "12/1/2026 23:50,A,12/2/2026 00:40,B,00412345678,TN,77K1234,40.1,-75.2,1.00,62.40",
    );
    const { chosen, tell } = choose(found, undefined);
    expect(tell).toBe(false);
    expect(names(found, chosen)).toEqual({
      date: "Exit Date/Time",
      enteredAt: "Entry Date/Time",
      entryPlaza: "Entry Plaza",
      exitPlaza: "Exit Plaza",
      tag: "Transponder Number",
      plate: "License Plate",
      plateState: "Plate State",
      amount: "Toll Amount",
      fee: "Fee Amount",
      lat: "Latitude",
      lng: "Longitude",
    });
  });

  it("never take a row's number for an ID", () => {
    const head = "Transaction #,Date,Tag,Amount";
    expect(guess(read(head, "1,12/1/2026,00412345678,5.25")).id).toBeUndefined();
    expect(guess(read(head, "90412345,12/1/2026,00412345678,5.25")).id).toBe("0");
    expect(guess(read("Ref No,Dt,Device,Amt", "1,12/1/2026,00412345678,5.25")).id).toBeUndefined();
  });

  it("are told to the server where it can't know them", () => {
    const strange = read("Txn Dt,Device,Amt", "12/1/2026,00412345678,5.25");
    expect(choose(strange, undefined)).toEqual({ chosen: { date: "0", tag: "1", amount: "2" }, tell: true });
    expect(choose(read("When,What", "12/1/2026,5.25"), undefined).tell).toBe(false);
    // The last file had fees, and this one has none.
    const kept = { date: "Txn Dt", tag: "Device", amount: "Amt", fee: "Fee" };
    expect(choose(strange, kept)).toEqual({ chosen: { date: "0", tag: "1", amount: "2" }, tell: true });
    expect(choose(strange, { date: "Txn Dt", tag: "Device", amount: "Amt" }).tell).toBe(false);
  });
});

describe("a toll", () => {
  it("names its plazas and what it was billed to", () => {
    expect(plazaSays(toll({ entryPlaza: "New Stanton" }))).toBe("New Stanton to Carlisle");
    expect(plazaSays(toll({ entryPlaza: "Carlisle" }))).toBe("Carlisle");
    expect(plazaSays(toll({ exitPlaza: null, kind: "fee" }))).toBe("Fee");
    expect(readBy(toll({ tagNumber: null, plate: "77K", plateState: "TN" }))).toBe("Plate TN 77K");
  });

  it("says what it waits for", () => {
    expect(tollSays(toll()).title).toBe("Ready");
    expect(tollSays(toll({ truckId: null })).title).toBe("No truck");
    expect(tollSays(toll({ truckId: null, kind: "fee", tagNumber: null })).title).toBe("Ready");
    expect(tollSays(toll({ flags: ["duplicate"] })).title).toBe("To check");
    expect(tollSays(toll({ flags: ["duplicate"], review: "ok" })).title).toBe("Ready");
    expect(tollSays(toll({ review: "disputed", truckId: null })).title).toBe("Disputed");
    expect(tollSays(toll({ expenseId: "e", review: "disputed" })).title).toBe("In expense");
    expect(holds(toll({ flags: ["billed_by_plate"] }))).toBe(false);
  });
});

describe("a transponder", () => {
  const span = (truckId: string, from: string | null, until: string | null): Span => ({
    truckId,
    trailerId: null,
    from,
    until,
  });
  const to = { truckId: "b", trailerId: null };
  it("is the same however its number is written", () => {
    expect(tagKey("00 12-3a")).toBe(tagKey("123A"));
    expect(tagKey("000")).toBe("0");
  });
  it("moves on a day, and the truck before keeps its tolls", () => {
    const after = moved([span("a", null, null)], to, { at: "2026-12-20T06:00:00.000Z" }) ?? [];
    expect(after).toEqual([
      span("a", null, "2026-12-20T06:00:00.000Z"),
      span("b", "2026-12-20T06:00:00.000Z", null),
    ]);
    expect(spanAt({ vehicles: after }, Date.parse("2026-12-20T05:59:00Z"))?.truckId).toBe("a");
    expect(spanAt({ vehicles: after }, Date.parse("2026-12-20T06:00:00Z"))?.truckId).toBe("b");
  });
  it("can't move before it came, and a wrong truck is put right in place", () => {
    const since = [span("a", "2026-12-10T00:00:00.000Z", null)];
    expect(moved(since, to, { at: "2026-12-09T00:00:00.000Z" })).toBeNull();
    expect(moved(since, to, { since: "2026-12-10T00:00:00.000Z" })).toEqual([
      span("b", "2026-12-10T00:00:00.000Z", null),
    ]);
    expect(moved(since, undefined, { since: null })).toEqual([]);
    expect(moved([], to, { at: "2026-12-09T00:00:00.000Z" })).toEqual([span("b", null, null)]);
  });
  it("has the day it moved put right, and the truck before keeps up with it", () => {
    const late = [span("a", null, "2026-12-20T00:00:00.000Z"), span("b", "2026-12-20T00:00:00.000Z", null)];
    const early = "2026-12-01T00:00:00.000Z";
    expect(moved(late, to, { since: early })).toEqual([span("a", null, early), span("b", early, null)]);
    // Taken out in between, it stays out until it came into the next.
    const gap = [span("a", null, "2026-12-05T00:00:00.000Z"), span("b", "2026-12-20T00:00:00.000Z", null)];
    expect(moved(gap, to, { since: "2026-12-18T00:00:00.000Z" })?.[0]).toEqual(gap[0]);
    expect(moved(gap, to, { since: early })?.[0]).toEqual(span("a", null, early));
    const known = [span("a", "2026-12-03T00:00:00.000Z", "2026-12-20T00:00:00.000Z"), late[1] as Span];
    expect(moved(known, to, { since: early })).toBeNull();
    // After a wrong entry is cleared, the right one can begin before the day it left.
    const cleared = moved(late, undefined, { since: null }) ?? [];
    expect(moved(cleared, to, { at: early })).toEqual([span("a", null, early), span("b", early, null)]);
  });
});

it("tolls go under an older expense only where they come to its amount", () => {
  const group = (amount: number, ...perhapsEntered: string[]) =>
    ({ amount, perhapsEntered }) as unknown as TollGroup;
  const two = [group(10.1, "e"), group(20.2, "e"), group(5)];
  expect(fitting(two, { id: "e", amount: 30.3 })).toEqual(two.slice(0, 2));
  expect(fitting(two, { id: "e", amount: 20.2 })).toEqual([two[1]]);
  expect(fitting(two, { id: "e", amount: 31 })).toBeNull();
  expect(fitting([group(10, "e"), group(10, "e")], { id: "e", amount: 10 })).toBeNull();
  expect(fitting(two, { id: "other", amount: 5 })).toBeNull();
});

it("says why some stay behind", () => {
  expect(leftSays({ unmatched: 2, toCheck: 0, disputed: 1, credits: 1 })).toBe(
    "2 without a truck, 1 disputed, 1 credit with no toll to offset",
  );
});
