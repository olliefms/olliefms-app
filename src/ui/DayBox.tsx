import { useState } from "react";

export const DAY = /^20\d\d-\d\d-\d\d$/;

/** A day a list or a report is asked for. A year half typed is a day too, so it waits for a whole one. */
export function DayBox(props: {
  label: string;
  value: string;
  onChange: (day: string) => void;
  min?: string;
  max?: string;
}) {
  const { label, value, onChange, min, max } = props;
  const [typed, setTyped] = useState<string>();
  return (
    <label className="field">
      {label}
      <input
        type="date"
        min={min || undefined}
        // Without one, Chrome lets a year run to six digits.
        max={max || "2099-12-31"}
        value={typed ?? value}
        onChange={(e) => {
          setTyped(e.target.value);
          if (!e.target.value || DAY.test(e.target.value)) onChange(e.target.value);
        }}
        onBlur={() => setTyped(undefined)}
      />
    </label>
  );
}
