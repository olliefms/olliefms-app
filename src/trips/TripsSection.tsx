import { NavLink, Route, Routes, useNavigate, useParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { AllTrips } from "./AllTrips.js";
import { Today } from "./Today.js";
import { TripPage } from "./TripPage.js";
import { Week } from "./Week.js";

const VIEWS = { today: "Today", week: "Week", all: "All trips" };

function Views({ view }: { view: keyof typeof VIEWS }) {
  useTitle(view === "today" ? "Trips" : `Trips, ${VIEWS[view].toLowerCase()}`);
  return (
    <>
      <header className="top">
        <h1>Trips</h1>
        <nav className="views" aria-label="How far to look">
          <NavLink to="/trips" end>
            {VIEWS.today}
          </NavLink>
          <NavLink to="/trips/week">{VIEWS.week}</NavLink>
          <NavLink to="/trips/all">{VIEWS.all}</NavLink>
        </nav>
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

export const TripsSection = () => (
  <Routes>
    <Route index element={<Views view="today" />} />
    <Route path="week" element={<Views view="week" />} />
    <Route path="all" element={<Views view="all" />} />
    <Route path=":id" element={<OneTrip />} />
    <Route path="*" element={<NotFound />} />
  </Routes>
);
