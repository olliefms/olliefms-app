import { reach } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useInstall, useMe, useOnline } from "../app.js";
import { useSaveAbout } from "../save.js";
import type { Stop, Trip } from "../trips/model.js";
import { useCan, useEvery, useHolds } from "../trips/queries.js";
import { pointLink } from "../trips/Site.js";
import { fileNames, fileScan, useOpenPage } from "../ui/Documents.js";
import { Glyph } from "../ui/Glyph.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import {
  draftOf,
  mayTell,
  type Tip,
  type TipDraft,
  TOPICS,
  tipAge,
  tipBody,
  tipDoubt,
  tipTitle,
} from "./model.js";

/** What is known of the places a trip goes to. One reading serves all its stops. */
export function useTripTips(trip: string) {
  const { client } = useInstall().session;
  const allowed = useCan()("trips.tips");
  return useQuery({
    queryKey: ["tips", "trip", trip],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => (await client.trips.tips(trip, { signal })).items,
  });
}
export const tipsOf = (items: ReturnType<typeof useTripTips>["data"], stop: string): Tip[] =>
  items?.find(({ stopIds }) => stopIds.includes(stop))?.tips ?? [];

/** Whether this person looks after every tip, or only tells of their own stops. */
export const useTipOffice = () => useHolds()("facilities:write");

/** The tips about a stop's facility, for whoever goes there and whoever sent them. */
export function StopTips({ trip, stop, now }: { trip: Trip; stop: Stop; now: number }) {
  const query = useTripTips(trip.id);
  const me = useMe();
  const may = useCan();
  const office = useTipOffice();
  if (!may("trips.tips") || !stop.facility) return null;
  const drives =
    reach(me, "trips.leaveTip") === "own" || trip.drivers.some(({ id }) => id === me.driverProfileId);
  const tells = drives && may("trips.leaveTip") && mayTell(trip, stop, now);
  const on = { trip: trip.id, stop: stop.id };
  const tips = tipsOf(query.data, stop.id);
  if (!tips.length && !tells && !office && !query.error) return null;
  return (
    <div>
      <h3>Tips</h3>
      {query.error && !query.data && (
        <p className="problem" role="alert">
          Tips couldn't be loaded. {query.error.message}
        </p>
      )}
      <TipList tips={tips} now={now} on={tells ? on : undefined} />
      {query.data && !tips.length && <p className="muted">None yet</p>}
      {(tells || office) && (
        <div className="actions">
          <Opens
            about={`, ${stop.facility.name}`}
            sheet={(close) => (
              <TipSheet to={tells ? on : { facility: stop.facility?.id ?? "" }} close={close} />
            )}
          >
            Add tip
          </Opens>
        </div>
      )}
    </div>
  );
}

interface On {
  trip: string;
  stop: string;
}

export function TipList({ tips, now, on }: { tips: Tip[]; now: number; on?: On | undefined }) {
  if (!tips.length) return null;
  return (
    <ul className="tips">
      {tips.map((tip) => (
        <TipRow key={tip.id} tip={tip} now={now} on={on} />
      ))}
    </ul>
  );
}

function TipRow({ tip, now, on }: { tip: Tip; now: number; on: On | undefined }) {
  const doubt = tipDoubt(tip);
  const { open, problem } = useOpenPage();
  const mayOpen = useCan()("documents.pageLink");
  const title = tipTitle(tip);
  const noted = tip.votes?.filter(({ note, counts }) => note && counts) ?? [];
  return (
    <li>
      <div>
        <p>
          <strong className={tip.topic === "hazard" ? "late" : undefined}>{title}</strong>
          {tip.text && <span className="notes"> {tip.text}</span>}
        </p>
        {doubt && <p className="late">{doubt}</p>}
        {noted.map(({ note, at }) => (
          <p key={at}>“{note}”</p>
        ))}
        {tip.hidden && <p className="late">Hidden: {tip.hidden.reason}</p>}
        <p className="muted">
          {tipAge(tip, now)}
          {tip.place && (
            <>
              {" · "}
              <a href={pointLink(tip.place)} target="_blank" rel="noreferrer">
                Map<span className="hidden"> of {title}</span>
              </a>
            </>
          )}
          {mayOpen &&
            tip.photoIds.map((id, i) => (
              <span key={id}>
                {" · "}
                <button type="button" className="link" onClick={() => open(id, 1)}>
                  Photo{tip.photoIds.length > 1 && ` ${i + 1}`}
                  <span className="hidden"> of {title}, in a new tab</span>
                </button>
              </span>
            ))}
        </p>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </div>
      <TipActions tip={tip} title={title} on={on} />
    </li>
  );
}

const READS = ["tips"];

function TipActions({ tip, title, on }: { tip: Tip; title: string; on: On | undefined }) {
  const { client } = useInstall().session;
  const office = useTipOffice();
  const about = `, ${title}`;
  const edit = (
    <Opens about={about} sheet={(close) => <TipSheet tip={tip} close={close} />}>
      Edit
    </Opens>
  );
  if (office)
    return (
      <div className="actions">
        {tip.hidden ? (
          <Opens
            about={about}
            sheet={(close) => (
              <Sure
                title={`Restore tip ${title}?`}
                submit="Restore"
                dismiss="Cancel"
                words="Drivers see it again."
                done="Tip restored."
                change={(idempotencyKey) =>
                  client.facilityTips.update(tip.id, { hidden: false }, { idempotencyKey })
                }
                reads={READS}
                close={close}
              />
            )}
          >
            Restore
          </Opens>
        ) : (
          <>
            {(tip.needsReview || !tip.checkedAt) && (
              <Now
                about={about}
                done="Tip confirmed."
                change={(idempotencyKey) =>
                  client.facilityTips.update(tip.id, { checked: true }, { idempotencyKey })
                }
              >
                Confirm
              </Now>
            )}
            {edit}
            <Opens about={about} sheet={(close) => <HideTip tip={tip} title={title} close={close} />}>
              Hide
            </Opens>
          </>
        )}
      </div>
    );
  if (tip.mine && tip.canChange)
    return (
      <div className="actions">
        {edit}
        <Opens
          about={about}
          sheet={(close) => (
            <Sure
              title={`Remove tip ${title}?`}
              submit="Remove"
              dismiss="Cancel"
              words="Other drivers no longer see it."
              done="Tip removed."
              change={(idempotencyKey) =>
                client.facilityTips.update(tip.id, { hidden: true }, { idempotencyKey })
              }
              reads={READS}
              close={close}
            />
          )}
        >
          Remove
        </Opens>
      </div>
    );
  if (!on) return null;
  return (
    <div className="actions">
      {(tip.myVote !== "confirm" || tip.status !== "current") && (
        <Now
          about={about}
          done="Tip confirmed."
          change={(idempotencyKey) =>
            client.trips.voteOnTip(on.trip, on.stop, tip.id, { verdict: "confirm" }, { idempotencyKey })
          }
        >
          Confirm
        </Now>
      )}
      {tip.myVote !== "outdated" && (
        <Opens about={about} sheet={(close) => <Outdated tip={tip} title={title} on={on} close={close} />}>
          Out of date
        </Opens>
      )}
    </div>
  );
}

/** A button that does its one thing at once. */
function Now(props: {
  children: string;
  about: string;
  done: string;
  change: (idempotencyKey: string) => Promise<unknown>;
}) {
  const online = useOnline();
  const save = useSaveAbout(READS, (_: null, idempotencyKey) => props.change(idempotencyKey));
  return (
    <button
      type="button"
      className="button quiet"
      disabled={!online || save.isPending}
      onClick={() =>
        save.mutate(null, { onSuccess: () => say(props.done), onError: (e) => say(e.message, true) })
      }
    >
      <Glyph>{props.children}</Glyph>
      <span className="hidden">{props.about}</span>
    </button>
  );
}

function Outdated(props: { tip: Tip; title: string; on: On; close: () => void }) {
  const { tip, title, on, close } = props;
  const { client } = useInstall().session;
  const [note, setNote] = useState("");
  const save = useSaveAbout(READS, (words: string, idempotencyKey) =>
    client.trips.voteOnTip(
      on.trip,
      on.stop,
      tip.id,
      { verdict: "outdated", ...(words ? { note: words } : {}) },
      { idempotencyKey },
    ),
  );
  return (
    <Sheet
      title={`Out of date: ${title}`}
      submit="Report"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(note.trim(), {
          onSuccess: () => {
            say("Reported.");
            close();
          },
        })
      }
    >
      <label className="field">
        What changed? (office only)
        <input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
    </Sheet>
  );
}

function HideTip({ tip, title, close }: { tip: Tip; title: string; close: () => void }) {
  const { client } = useInstall().session;
  const [reason, setReason] = useState("");
  const save = useSaveAbout(READS, (hiddenReason: string, idempotencyKey) =>
    client.facilityTips.update(tip.id, { hidden: true, hiddenReason }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Hide tip ${title}?`}
      submit="Hide"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(reason.trim(), {
          onSuccess: () => {
            say("Tip hidden from drivers.");
            close();
          },
        })
      }
    >
      <label className="field">
        Reason
        <input
          required
          pattern=".*\S.*"
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
    </Sheet>
  );
}

/** Adds a tip, or changes one. */
export function TipSheet(props: { tip?: Tip; to?: On | { facility: string }; close: () => void }): ReactNode {
  const { tip, to, close } = props;
  const { client } = useInstall().session;
  const office = useTipOffice();
  const mayFile = useCan()("documents.create");
  const [was] = useState(() => draftOf(tip));
  const [form, setForm] = useState(was);
  const [files, setFiles] = useState<File[]>([]);
  const [finding, setFinding] = useState("");
  const save = useSaveAbout(
    READS,
    async ({ draft }: { draft: TipDraft; files: string[] }, idempotencyKey) => {
      const body = tipBody(draft, tip && was);
      const saved =
        tip && !Object.keys(body).length
          ? tip
          : tip
            ? await client.facilityTips.update(tip.id, body, { idempotencyKey })
            : to && "facility" in to
              ? await client.facilityTips.create(
                  { ...body, topic: draft.topic, facilityId: to.facility },
                  { idempotencyKey },
                )
              : to
                ? await client.trips.leaveTip(
                    to.trip,
                    to.stop,
                    { ...body, topic: draft.topic },
                    { idempotencyKey },
                  )
                : undefined;
      return saved
        ? fileScan(
            client,
            { type: "photo", links: [{ kind: "facilityTip", id: saved.id }] },
            files,
            idempotencyKey,
          )
        : "";
    },
  );
  const answers = TOPICS[form.topic].answers;
  const locate = () => {
    setFinding("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const near = (degrees: number) => Number(degrees.toFixed(5));
        setForm((now) => ({ ...now, place: { lat: near(coords.latitude), lng: near(coords.longitude) } }));
        setFinding("");
      },
      () => setFinding("Your location isn't available."),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };
  return (
    <Sheet
      title={tip ? "Edit tip" : "Add tip"}
      submit={tip ? "Save" : "Add"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { draft: form, files: fileNames(files) },
          {
            onSuccess: (wrong) => {
              say(`Tip ${tip ? "saved" : "added"}.${wrong}`, !!wrong);
              close();
            },
          },
        )
      }
    >
      <p className="muted">All drivers sent here see it.</p>
      <label className="field">
        About
        <select
          value={form.topic}
          disabled={!!tip && !office}
          onChange={(e) => setForm({ ...form, topic: e.target.value as TipDraft["topic"], answer: "" })}
        >
          {Object.entries(TOPICS).map(([topic, { name }]) => (
            <option key={topic} value={topic}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {answers && (
        <label className="field">
          Answer
          <select value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })}>
            <option value="">Not set</option>
            {Object.entries(answers).map(([answer, name]) => (
              <option key={answer} value={answer}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        Details
        <textarea
          rows={3}
          maxLength={1000}
          required={!form.answer && !form.place}
          value={form.text}
          onChange={(e) => setForm({ ...form, text: e.target.value })}
        />
      </label>
      {mayFile && (
        <label className="field">
          Photos
          <input
            type="file"
            multiple
            accept="image/*"
            onChange={(e) => setFiles([...(e.target.files ?? [])])}
          />
        </label>
      )}
      <div className="actions">
        {form.place ? (
          <>
            <a href={pointLink(form.place)} target="_blank" rel="noreferrer">
              Marked on the map
            </a>
            <button type="button" className="button quiet" onClick={() => setForm({ ...form, place: null })}>
              Remove location
            </button>
          </>
        ) : (
          "geolocation" in navigator && (
            <button type="button" className="button quiet" onClick={locate}>
              Mark my location
            </button>
          )
        )}
        <span role="status" className="muted">
          {finding}
        </span>
      </div>
    </Sheet>
  );
}
