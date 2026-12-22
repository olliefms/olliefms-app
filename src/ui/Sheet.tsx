import { type FormEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { clock } from "../time.js";

/** A form over the page. Escape and Cancel close it, and the browser keeps the keyboard inside. */
export function Sheet(props: {
  title: string;
  submit: string;
  dismiss?: string;
  busy: boolean;
  problem?: string;
  close: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const opener = document.activeElement;
    if (!dialog.current?.open) dialog.current?.showModal();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      else document.getElementById("main")?.focus({ preventScroll: true });
    };
  }, []);
  const send = (e: FormEvent) => {
    e.preventDefault();
    props.onSubmit();
  };
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby={title} onClose={props.close}>
      <form onSubmit={send}>
        <h2 id={title}>{props.title}</h2>
        {props.children}
        {props.problem && (
          <p className="problem" role="alert">
            {props.problem}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={props.busy}>
            {props.busy ? "Saving…" : props.submit}
          </button>
          <button type="button" className="button quiet" onClick={props.close}>
            {props.dismiss ?? "Cancel"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Says whose clock a time box is on, where it isn't the reader's own. */
export function Zoned({ words, zone }: { words: string; zone: string }) {
  const zoneName = /[A-Z]{2,}.*$|GMT.*$/.exec(clock(Date.now(), zone))?.[0];
  return (
    <span>
      {words}
      {zoneName && ` (${zoneName} time)`}
    </span>
  );
}
