import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useInstall } from "../app.js";
import { useSave } from "../save.js";
import { COUNTRIES } from "./countries.js";
import type { Choice } from "./Pick.js";
import { Sheet } from "./Sheet.js";

const BOXES = [
  ["name", "Name", 200],
  ["line1", "Address", 200],
  ["city", "City", 100],
  ["state", "State or province, such as TX", 64],
  ["postalCode", "Postal code", 20],
] as const;

/** Adds a place that isn't on file, with what a stop needs. The server finds it on the map. */
export function AddPlace({ done, close }: { done: (place: Choice) => void; close: () => void }) {
  const { client } = useInstall().session;
  const queries = useQueryClient();
  const [form, setForm] = useState({
    name: "",
    line1: "",
    city: "",
    state: "",
    postalCode: "",
    country: "US",
  });
  const save = useSave(
    ({ name, postalCode, ...address }: typeof form, idempotencyKey) =>
      client.facilities.create(
        { name, address: { ...address, ...(postalCode ? { postalCode } : {}) } },
        { idempotencyKey },
      ),
    () => queries.invalidateQueries({ queryKey: ["find", "facilities"] }),
  );
  return (
    <Sheet
      title="Add a place"
      submit="Add it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(form, {
          onSuccess: (f) =>
            done({
              id: f.id,
              label: f.name,
              more: `${f.address.city}, ${f.address.state}`,
              zone: f.timezone,
            }),
        })
      }
    >
      {BOXES.map(([name, label, most]) => (
        <label key={name} className="field">
          {label}
          <input
            maxLength={most}
            required={name !== "postalCode"}
            value={form[name]}
            onChange={(e) => setForm({ ...form, [name]: e.target.value })}
          />
        </label>
      ))}
      <label className="field">
        Country
        <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
          {COUNTRIES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </Sheet>
  );
}
