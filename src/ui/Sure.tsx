import { useSaveAbout } from "../save.js";
import { say } from "./Said.js";
import { Sheet } from "./Sheet.js";

/** Asks before something that needs no more than a yes. */
export function Sure<T>(props: {
  title: string;
  submit: string;
  dismiss: string;
  words: string;
  done: string;
  change: (idempotencyKey: string) => Promise<T>;
  after?: (result: T) => void;
  /** What to read again after it, by the names of the pages' reads. */
  reads: string[];
  close: () => void;
}) {
  const save = useSaveAbout(props.reads, (_: null, idempotencyKey) => props.change(idempotencyKey));
  return (
    <Sheet
      title={props.title}
      submit={props.submit}
      dismiss={props.dismiss}
      busy={save.isPending}
      problem={save.error?.message}
      close={props.close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: (result) => {
            say(props.done);
            props.close();
            props.after?.(result);
          },
        })
      }
    >
      <p>{props.words}</p>
    </Sheet>
  );
}
