import { Link, NavLink, Route, Routes, useParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { useCan } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { AllLoads, LoadPages, useLoadPages } from "./AllLoads.js";
import { LoadForm } from "./LoadForm.js";
import { LoadPage } from "./LoadPage.js";
import { useLoad, useOwnOnly } from "./queries.js";
import { Today } from "./Today.js";
import { Week } from "./Week.js";

const VIEWS = { today: "Today", week: "Week", all: "All loads" };

function Views({ view }: { view: keyof typeof VIEWS }) {
  const may = useCan();
  const own = useOwnOnly();
  useTitle(view === "today" ? "Loads" : `Loads, ${VIEWS[view].toLowerCase()}`);
  if (own) return <OwnLoads />;
  return (
    <>
      <header className="top">
        <h1>Loads</h1>
        <div className="actions">
          <nav className="views" aria-label="How far to look">
            <NavLink to="/loads" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/loads/week">{VIEWS.week}</NavLink>
            <NavLink to="/loads/all">{VIEWS.all}</NavLink>
          </nav>
          {may("loads.create") && (
            <Link className="button" to="/loads/new">
              <Glyph>New load</Glyph>
            </Link>
          )}
        </div>
      </header>
      {view === "today" ? <Today /> : view === "week" ? <Week /> : <AllLoads />}
    </>
  );
}

/** For somebody shown only the loads on their own trips: the numbers and what to do with them. */
function OwnLoads() {
  const pages = useLoadPages({ order: "oldest" });
  return (
    <>
      <h1>Your loads</h1>
      <LoadPages pages={pages} title="On your trips" />
    </>
  );
}

function OneLoad() {
  const { id = "" } = useParams();
  return <LoadPage key={id} id={id} />;
}

function EditLoad() {
  const { id = "" } = useParams();
  const query = useLoad(id, true);
  // What was read before can be old, and a form keeps what it is opened on.
  return (
    <Reading query={query} what="Load">
      {query.data && query.isFetchedAfterMount && <LoadForm key={id} load={query.data} />}
    </Reading>
  );
}

export function LoadsSection() {
  const may = useCan();
  return (
    <Routes>
      <Route index element={<Views view="today" />} />
      <Route path="week" element={<Views view="week" />} />
      <Route path="all" element={<Views view="all" />} />
      {may("loads.create") && <Route path="new" element={<LoadForm />} />}
      <Route path=":id" element={<OneLoad />} />
      {may("loads.update") && <Route path=":id/edit" element={<EditLoad />} />}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
