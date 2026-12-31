import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

export interface Choice {
  id: string;
  label: string;
  /** What tells it from others of its name. */
  more?: string;
  /** A place's time zone, null where it isn't known yet. */
  zone?: string | null;
}

/** What a form's box holds, by the name read since where it is still the one the form opened with. */
export const byName = (now: Choice | undefined, was: Choice | undefined): Choice | undefined =>
  now && now.id === was?.id ? was : now;

/** A box to find one record by typing part of its name. What is typed counts for nothing until one is chosen. */
export function Pick(props: {
  label: string;
  /** Names the search among the pages' reads. */
  of: string;
  find: (q: string, signal: AbortSignal) => Promise<Choice[]>;
  value: Choice | undefined;
  onChange: (choice: Choice | undefined) => void;
  disabled?: boolean;
  optional?: boolean;
  /** What it stands for while it is empty. */
  placeholder?: string | undefined;
}) {
  const { label, of, find, value, onChange, disabled, optional = false } = props;
  const id = useId();
  const [typed, setTyped] = useState(value?.label ?? "");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [asked, setAsked] = useState("");
  // Chosen from outside, such as a place that was just added.
  const chosen = value?.id;
  const name = value?.label;
  // The name can come after the choice, and a choice taken away from outside takes its name with it.
  // Typing takes one away too, but by then the box holds something else.
  const named = useRef(name);
  // At once, and not after what is typed next: that would be written over by the name.
  useLayoutEffect(() => {
    const was = named.current;
    named.current = name;
    if (chosen) setTyped(name ?? "");
    else if (was) setTyped((typed) => (typed === was ? "" : typed));
  }, [chosen, name]);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(value ? "" : typed.trim()), 200);
    return () => clearTimeout(timer);
  }, [typed, value]);
  const {
    data = [],
    error,
    isPlaceholderData,
  } = useQuery({
    queryKey: ["find", of, asked],
    enabled: open,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    queryFn: ({ signal }) => find(asked, signal),
  });
  const shown = open && !disabled;
  // The list can still be the one for what was typed a moment ago.
  const current = !isPlaceholderData && asked === (value ? "" : typed.trim());
  useEffect(() => {
    if (shown) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [shown, id, at]);
  const take = (choice: Choice | undefined) => {
    if (!choice) return;
    onChange(choice);
    setTyped(choice.label);
    setOpen(false);
  };
  return (
    <div className="field pick">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        role="combobox"
        autoComplete="off"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={shown && data[at] ? `${id}-${at}` : undefined}
        disabled={disabled}
        placeholder={props.placeholder}
        required={!optional}
        ref={(box) => box?.setCustomValidity(value || !typed ? "" : "Select from the list")}
        value={typed}
        onFocus={() => setOpen(!value)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setTyped(e.target.value);
          setOpen(true);
          setAt(0);
          onChange(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!shown) setOpen(true);
            else setAt(Math.max(0, Math.min(data.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter" && shown) {
            e.preventDefault();
            if (current) take(data[at]);
          } else if (e.key === "Escape" && shown) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {shown && (
        <div className="choices">
          <div id={`${id}-list`} role="listbox" aria-label={label}>
            {data.map((choice, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the box has the keyboard, and its Enter chooses
              <div
                key={choice.id}
                id={`${id}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === at}
                // Keeps the keyboard in the box: losing it closes the list before the click.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => take(choice)}
              >
                {choice.label} {choice.more && <span className="muted">{choice.more}</span>}
              </div>
            ))}
          </div>
          {error ? <p role="alert">{error.message}</p> : !data.length && <p className="muted">No matches.</p>}
        </div>
      )}
    </div>
  );
}
