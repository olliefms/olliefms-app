import { Link, NavLink, Route, Routes, useNavigate, useParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { AllTrips } from "./AllTrips.js";
import { useCan, useMakesTrips, useTrip } from "./queries.js";
import { Today } from "./Today.js";
import { TripForm } from "./TripForm.js";
import { TripPage } from "./TripPage.js";
import { Week } from "./Week.js";

const VIEWS = { today: "Today", week: "Week", all: "All trips" };

function Views({ view }: { view: keyof typeof VIEWS }) {
  const makes = useMakesTrips();
  useTitle(view === "today" ? "Trips" : `Trips, ${VIEWS[view].toLowerCase()}`);
  return (
    <>
      <header className="top">
        <h1>Trips</h1>
        <div className="actions">
          <nav className="views" aria-label="How far to look">
            <NavLink to="/trips" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/trips/week">{VIEWS.week}</NavLink>
            <NavLink to="/trips/all">{VIEWS.all}</NavLink>
          </nav>
          {makes && (
            <Link className="button" to="/trips/new">
              <Glyph>New trip</Glyph>
            </Link>
          )}
        </div>
      </header>
      {view === "today" ? <Today /> : view === "week" ? <Week /> : <AllTrips />}
    </>
  );
}

function OneTrip() {
  const { id = "" } = useParams();
  const go = useNavigate();
  return <TripPage key={id} id={id} back={() => go("/trips")} />;
}

function EditTrip() {
  const { id = "" } = useParams();
  const query = useTrip(id, true);
  // What was read before can be old, and a form keeps what it is opened on.
  return (
    <Reading query={query} what="Trip">
      {query.data && !query.isPlaceholderData && query.isFetchedAfterMount && (
        <TripForm key={id} trip={query.data} />
      )}
    </Reading>
  );
}

export function TripsSection() {
  const may = useCan();
  const makes = useMakesTrips();
  return (
    <Routes>
      <Route index element={<Views view="today" />} />
      <Route path="week" element={<Views view="week" />} />
      <Route path="all" element={<Views view="all" />} />
      {makes && <Route path="new" element={<TripForm />} />}
      <Route path=":id" element={<OneTrip />} />
      {may("trips.update") && <Route path=":id/edit" element={<EditTrip />} />}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
