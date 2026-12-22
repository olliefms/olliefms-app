import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";

/** What a list was asked for, kept in the page's address, and its search box. */
export function useAsked() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const set = (name: string, value: string) =>
    setParams(
      (was) => {
        if (value) was.set(name, value);
        else was.delete(name);
        return was;
      },
      { replace: true },
    );
  const [typed, setTyped] = useState(q);
  // A search that changed in the address by a link or by Back goes in the box too.
  const written = useRef(q);
  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setTyped(q);
  }, [q]);
  useEffect(() => {
    const words = typed.trim();
    if (words === q || q !== written.current) return;
    // A search reads everything there is, so it waits for a pause.
    const timer = setTimeout(() => {
      written.current = words;
      set("q", words);
    }, 350);
    return () => clearTimeout(timer);
  });
  const box = { value: typed, onChange: (e: ChangeEvent<HTMLInputElement>) => setTyped(e.target.value) };
  return { params, q, set, box };
}
