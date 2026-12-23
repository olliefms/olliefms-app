/** One kind of note under its own name, so that it is plain who reads it, even while there is none. */
export function Notes({ title, words }: { title: string; words: string | null | undefined }) {
  return (
    <div>
      <h3>{title}</h3>
      {words ? <p className="notes">{words}</p> : <p className="muted">None</p>}
    </div>
  );
}
