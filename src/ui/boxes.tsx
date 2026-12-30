import { useState } from "react";

export type Draft = Record<string, string>;

const MOST = 9_999_999.99;

/** What a sheet's boxes hold, and what was changed in them. */
export function useBoxes(first: Draft) {
  const [was] = useState(first);
  const [now, setNow] = useState(first);
  const set = (name: string, value: string) => setNow((all) => ({ ...all, [name]: value }));
  const typed = (name: string) => (now[name] ?? "").trim();
  const changed = (name: string) => typed(name) !== (was[name] ?? "").trim();
  const line = (name: string, label: string, more: { required?: boolean; most?: number } = {}) => (
    <label className="field">
      {label}
      <input
        required={more.required}
        maxLength={more.most ?? 200}
        value={now[name] ?? ""}
        onChange={(e) => set(name, e.target.value)}
      />
    </label>
  );
  const day = (
    name: string,
    label: string,
    more: { required?: boolean; min?: string; max?: string } = {},
  ) => (
    <label className="field">
      {label}
      <input
        type="date"
        required={more.required}
        min={more.min || undefined}
        max={more.max || undefined}
        value={now[name] ?? ""}
        onChange={(e) => set(name, e.target.value)}
      />
    </label>
  );
  const dollars = (
    name: string,
    label: string,
    more: { required?: boolean; zero?: boolean; signed?: boolean; most?: number } = {},
  ) => (
    <label className="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        required={more.required}
        min={more.signed ? -MOST : more.zero ? 0 : 0.01}
        max={more.most ?? MOST}
        step="0.01"
        value={now[name] ?? ""}
        onChange={(e) => set(name, e.target.value)}
      />
    </label>
  );
  const choice = (name: string, label: string, options: Record<string, string>, first?: string) => (
    <label className="field">
      {label}
      <select required={!!first} value={now[name] ?? ""} onChange={(e) => set(name, e.target.value)}>
        {first && <option value="">{first}</option>}
        {Object.entries(options).map(([value, words]) => (
          <option key={value} value={value}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
  const text = (name: string, label: string) => (
    <label className="field">
      {label}
      <textarea
        rows={3}
        maxLength={10_000}
        value={now[name] ?? ""}
        onChange={(e) => set(name, e.target.value)}
      />
    </label>
  );
  return { was, now, set, typed, changed, line, day, dollars, choice, text };
}
export const number = (typed: string) => (typed ? Number(typed) : null);
