import { useEffect, useState } from "react";
import { Icon } from "./Icon.js";

/** A number somebody has to give at a gate or paste elsewhere: pressed, it is copied. */
export function Copy({ value, what }: { value: string; what: string }) {
  const [says, setSays] = useState("");
  useEffect(() => {
    if (!says) return;
    const timer = setTimeout(() => setSays(""), 2000);
    return () => clearTimeout(timer);
  }, [says]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setSays("Copied");
    } catch {
      setSays("Couldn't copy");
    }
  };
  return (
    <>
      <button type="button" className="copy" title="Copy" onClick={copy}>
        <span className="hidden">Copy {what} </span>
        <strong>{value}</strong>
        <Icon name={says === "Copied" ? "check" : "copy"} size={14} />
      </button>
      <span role="status">{says && ` ${says}`}</span>
    </>
  );
}
