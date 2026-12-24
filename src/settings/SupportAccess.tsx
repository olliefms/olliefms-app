import { useTitle } from "../app.js";
import { when } from "../time.js";
import { Reading } from "../ui/Reading.js";
import { useSupportLooks } from "./queries.js";

/** The server lists no more than this. */
const LATEST = 100;

/** When somebody who runs the server looked at how this company is set up. */
export function SupportAccess() {
  const query = useSupportLooks();
  useTitle("Support access");
  return (
    <>
      <h1>Support access</h1>
      <p className="lead">
        Each time support opened this company's setup. That view has no loads, pay or documents.
      </p>
      <Reading query={query} what="Support access">
        {query.data?.length ? (
          <section className="card" aria-label="Support access">
            <table>
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Name</th>
                  <th scope="col">Reason</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map(({ at, by, reason }) => (
                  <tr key={`${at} ${by} ${reason}`}>
                    <td>
                      <time dateTime={at}>{when(at)}</time>
                    </td>
                    <td>{by}</td>
                    <td className="address">{reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {query.data.length >= LATEST && (
              <p className="muted">The latest {LATEST}. The export has all of them.</p>
            )}
          </section>
        ) : (
          <p className="card">None yet.</p>
        )}
      </Reading>
    </>
  );
}
