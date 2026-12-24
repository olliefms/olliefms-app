import { type FormEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { clock } from "../time.js";
import { Reading } from "./Reading.js";

/** A dialog that opens as it appears, and gives the keyboard back when it goes. */
export function useDialog() {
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
  return { dialog, title };
}

/** What a sheet is about, read first. It is a sheet already while that is on its way, or can't be read. */
export function ReadingSheet(props: {
  query: Parameters<typeof Reading>[0]["query"];
  what: string;
  close: () => void;
  children: ReactNode;
}) {
  return props.query.data === undefined ? <Waiting {...props} /> : props.children;
}
function Waiting({ query, what, close }: Omit<Parameters<typeof ReadingSheet>[0], "children">) {
  const { dialog, title } = useDialog();
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby={title} onClose={close}>
      <h2 id={title}>{what}</h2>
      <Reading query={query} what={what}>
        {null}
      </Reading>
      <div className="actions">
        <button type="button" className="button quiet" onClick={close}>
          Close
        </button>
      </div>
    </dialog>
  );
}

/** Why something can't be done now, and what to do instead, where its button would otherwise just be gone. */
export function Refusal(props: { title: string; close: () => void; children: ReactNode }) {
  const { dialog, title } = useDialog();
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby={title} onClose={props.close}>
      <h2 id={title}>{props.title}</h2>
      {props.children}
      <div className="actions">
        <button type="button" className="button quiet" onClick={props.close}>
          Close
        </button>
      </div>
    </dialog>
  );
}

/** A form over the page. Escape and Cancel close it, and the browser keeps the keyboard inside. */
export function Sheet(props: {
  title: string;
  submit: string;
  dismiss?: string;
  busy: boolean;
  /** Something the form still waits for, which only sending it has to wait for too. */
  waiting?: boolean;
  problem?: string;
  close: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const { dialog, title } = useDialog();
  const send = (e: FormEvent) => {
    e.preventDefault();
    props.onSubmit();
  };
  // Closed while it saves, nobody would hear how that went. The browser closes a dialog on a second
  // Escape whatever it is told, so then it opens again.
  const closed = () => {
    if (props.busy) dialog.current?.showModal();
    else props.close();
  };
  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby={title}
      onClose={closed}
      onCancel={(e) => props.busy && e.preventDefault()}
    >
      <form onSubmit={send}>
        <h2 id={title}>{props.title}</h2>
        {props.children}
        {props.problem && (
          <p className="problem" role="alert">
            {props.problem}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={props.busy || props.waiting}>
            {props.busy ? "Saving…" : props.submit}
          </button>
          <button type="button" className="button quiet" disabled={props.busy} onClick={props.close}>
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
