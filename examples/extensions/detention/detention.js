const FREE = 120;
const table = document.querySelector("table");
const status = document.querySelector("p");

const duration = (minutes) =>
  minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;

olliefms.onContext(async ({ record }) => {
  try {
    const trip = await olliefms.read("trips.get", { path: { id: record.id } });
    const rows = (trip.stops ?? [])
      .filter((stop) => stop.actualArrival)
      .map((stop) => {
        const left = stop.actualDeparture ? Date.parse(stop.actualDeparture) : Date.now();
        const minutes = Math.max(0, Math.round((left - Date.parse(stop.actualArrival)) / 60_000));
        const over = Math.max(0, minutes - FREE);
        const row = document.createElement("tr");
        // textContent, never innerHTML: names are typed by people.
        for (const words of [
          stop.name ?? "Stop",
          duration(minutes) + (stop.actualDeparture ? "" : " so far"),
          over ? duration(over) : "None",
        ])
          row.appendChild(document.createElement("td")).textContent = words;
        if (over) row.lastChild.className = "over";
        return row;
      });
    table.tBodies[0].replaceChildren(...rows);
    table.hidden = !rows.length;
    status.hidden = rows.length > 0;
    status.textContent = "No stops reached yet.";
  } catch (error) {
    table.hidden = true;
    status.hidden = false;
    status.textContent = error.message;
  }
});
