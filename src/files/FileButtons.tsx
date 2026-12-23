import { useOnline } from "../app.js";
import { Glyph } from "../ui/Glyph.js";
import { useView } from "../ui/Sheets.js";
import { type Part, useSave } from "./save.js";
import { Viewer } from "./Viewer.js";

/** Looks at a file here, or saves it. */
export function FileButtons(props: {
  /** Read over the file. */
  title: string;
  parts: Part[];
  /** Where a page has other things to view: "PDF". */
  kind?: string;
  /** For whoever hears the buttons without seeing what is beside them. */
  about?: string;
}) {
  const { title, parts, kind, about } = props;
  const online = useOnline();
  const view = useView();
  const { busy, problem, save } = useSave();
  const words = (verb: string) => (
    <>
      <Glyph>{kind ? `${verb} ${kind}` : verb}</Glyph>
      {about && <span className="hidden"> {about}</span>}
    </>
  );
  return (
    <>
      <button
        type="button"
        className="button quiet"
        disabled={!online}
        onClick={() => view((close) => <Viewer title={title} parts={parts} close={close} />)}
      >
        {words("View")}
      </button>
      <button
        type="button"
        className="button quiet"
        disabled={!online || busy}
        onClick={() => save(parts.map(({ name, get }) => ({ name, get: async () => (await get()).blob() })))}
      >
        {words("Download")}
      </button>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
