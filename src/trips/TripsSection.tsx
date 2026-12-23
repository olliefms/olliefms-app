import { Link, Navigate, NavLink, Route, Routes, useNavigate, useParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { AllTrips } from "./AllTrips.js";
import { ToConfirmCards } from "./Changes.js";
import { Mine } from "./Mine.js";
import { useCan, useMakesTrips, useOwnTrips, useTrip } from "./queries.js";
import { Today } from "./Today.js";
import { TripForm } from "./TripForm.js";
import { TripPage } from "./TripPage.js";
import { Week } from "./Week.js";

const VIEWS = { today: "Today", week: "Week", all: "All trips" };

function Views({ view }: { view: keyof typeof VIEWS }) {
  const makes = useMakesTrips();
  const own = useOwnTrips();
  useTitle(own ? "Your trips" : view === "today" ? "Trips" : `Trips, ${VIEWS[view].toLowerCase()}`);
  // A week is laid out by truck, and a driver has one.
  if (own && view === "week") return <Navigate to="/trips" replace />;
  return (
    <>
      <header className="top">
        <h1>{own ? "Your trips" : "Trips"}</h1>
        <div className="actions">
          <nav className="views" aria-label="Views">
            <NavLink to="/trips" end>
              {own ? "Current" : VIEWS.today}
            </NavLink>
            {!own && <NavLink to="/trips/week">{VIEWS.week}</NavLink>}
            <NavLink to="/trips/all">{VIEWS.all}</NavLink>
          </nav>
          {makes && (
            <Link className="button" to="/trips/new">
              <Glyph>New trip</Glyph>
            </Link>
          )}
        </div>
      </header>
      {view === "today" && <ToConfirmCards />}
      {view === "today" ? own ? <Mine /> : <Today /> : view === "week" ? <Week /> : <AllTrips />}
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
