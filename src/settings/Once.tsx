import { useEffect, useId, useRef, useState } from "react";

/** Something the server tells once and never again, such as a link or a secret, to be copied before it goes. */
export function Once(props: {
  title: string;
  items: [label: string, value: string][];
  words: string;
  close: () => void;
}) {
  const { title, items, words, close } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(`${label} copied.`);
    } catch {
      setCopied("Your browser doesn't let the app copy. Select it and copy it yourself.");
    }
  };
  return (
    // Escape by mistake would lose it for good, so only the button closes it.
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby={id}
      onCancel={(e) => e.preventDefault()}
      onClose={() => dialog.current?.showModal()}
    >
      <h2 id={id}>{title}</h2>
      <p>{words}</p>
      {items.map(([label, value]) => (
        <div key={label} className="once">
          <label className="field">
            {label}
            <input readOnly value={value} onFocus={(e) => e.target.select()} />
          </label>
          <button type="button" className="button quiet" onClick={() => copy(label, value)}>
            Copy<span className="hidden"> {label.toLowerCase()}</span>
          </button>
        </div>
      ))}
      <p role="status">{copied}</p>
      <div className="actions">
        <button type="button" className="button" onClick={close}>
          I have it, close this
        </button>
      </div>
    </dialog>
  );
}
