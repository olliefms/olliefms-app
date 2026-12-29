import { reach } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useInstall, useMe, useOnline } from "../app.js";
import { named } from "../files/save.js";
import { Viewer } from "../files/Viewer.js";
import { usePayees } from "../pay/queries.js";
import { useSaveAbout } from "../save.js";
import type { Stop, Trip } from "../trips/model.js";
import { useCan, useEvery, useHolds } from "../trips/queries.js";
import { pointLink } from "../trips/Site.js";
import { fileNames, fileScan } from "../ui/Documents.js";
import { Glyph } from "../ui/Glyph.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens, useView } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import {
  type By,
  draftOf,
  mayTell,
  type Tip,
  type TipDraft,
  TOPICS,
  tipAge,
  tipBody,
  tipDoubt,
  tipTitle,
  writers,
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

/** Whether this person may tell of a stop: as its driver, or for the office. */
function useTells(trip: Trip, stop: Stop, now: number) {
  const me = useMe();
  const may = useCan();
  const office = useTipOffice();
  const drives =
    reach(me, "trips.leaveTip") === "own" || trip.drivers.some(({ id }) => id === me.driverProfileId);
  const seen = may("trips.tips") && !!stop.facility;
  return { seen, tells: drives && may("trips.leaveTip") && mayTell(trip, stop, now), office };
}

/** Adds a tip about a stop's facility, from among the stop's other buttons. */
export function AddTip({ trip, stop, now }: { trip: Trip; stop: Stop; now: number }) {
  const { seen, tells, office } = useTells(trip, stop, now);
  const { facility } = stop;
  if (!seen || !facility || !(tells || office)) return null;
  return (
    <Opens
      about={`, ${facility.name}`}
      sheet={(close) => (
        <TipSheet to={tells ? { trip: trip.id, stop: stop.id } : { facility: facility.id }} close={close} />
      )}
    >
      Add tip
    </Opens>
  );
}

/** The tips about a stop's facility, for whoever goes there and whoever sent them. */
export function StopTips({ trip, stop, now }: { trip: Trip; stop: Stop; now: number }) {
  const query = useTripTips(trip.id);
  const { seen, tells } = useTells(trip, stop, now);
  const tips = tipsOf(query.data, stop.id);
  const failed = query.error && !query.data;
  if (!seen || !(tips.length || failed)) return null;
  return (
    <div>
      <h3>Tips</h3>
      {failed && (
        <p className="problem" role="alert">
          Tips couldn't be loaded. {query.error.message}
        </p>
      )}
      <TipList tips={tips} now={now} on={tells ? { trip: trip.id, stop: stop.id } : undefined} />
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
  const { client } = useInstall().session;
  const view = useView();
  const mayOpen = useCan()("documents.pageContent");
  const title = tipTitle(tip);
  const photos = named(
    title,
    tip.photoIds.map((id) => () => client.documents.pageContent(id, 1)),
  );
  const { payees } = usePayees();
  const names = new Map(payees.map(({ id, name }) => [id, name]));
  const who = (by: By) => writers(by, names);
  const reports = tip.votes?.filter(({ verdict, counts }) => verdict === "outdated" && counts) ?? [];
  const row = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const at = row.current;
    // A tip that was dealt with leaves the list, and the keyboard's place would go with it.
    return () => {
      if (at?.contains(document.activeElement)) queueMicrotask(toHeading);
    };
  }, []);
  return (
    <li ref={row} tabIndex={-1}>
      <div>
        <p>
          <strong className={tip.topic === "hazard" ? "late" : undefined}>{title}</strong>
          {tip.text && <span className="notes"> {tip.text}</span>}
        </p>
        {doubt && <p className="late">{doubt}</p>}
        {reports.map((vote) => (
          <p key={vote.at}>
            Reported{who(vote) && ` by ${who(vote)}`}
            {vote.note && `: “${vote.note}”`} <span className="muted">(office only)</span>
          </p>
        ))}
        {tip.hidden && <p className="late">Hidden: {tip.hidden.reason}</p>}
        <p className="muted">
          {tipAge(tip, now, who(tip))}
          {tip.place && (
            <>
              {" · "}
              <a href={pointLink(tip.place)} target="_blank" rel="noreferrer">
                Map<span className="hidden"> of {title}</span>
              </a>
            </>
          )}
          {mayOpen && photos.length > 0 && (
            <>
              {" · "}
              <button
                type="button"
                className="link"
                onClick={() => view((close) => <Viewer title={title} parts={photos} close={close} />)}
              >
                {photos.length > 1 ? `${photos.length} photos` : "Photo"}
                <span className="hidden"> of {title}</span>
              </button>
            </>
          )}
        </p>
      </div>
      <TipActions tip={tip} title={title} on={on} />
    </li>
  );
}

function toHeading() {
  const heading = document.querySelector("h1");
  heading?.setAttribute("tabindex", "-1");
  heading?.focus({ preventScroll: true });
}

const READS = ["tips", "attention"];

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
      onClick={({ currentTarget }) => {
        // The button goes once it is pressed, so its row keeps the keyboard's place.
        const row = currentTarget.closest("li");
        save.mutate(null, {
          onSuccess: () => {
            const at = document.activeElement;
            if (!at || at === document.body || row?.contains(at)) row?.focus({ preventScroll: true });
            say(props.done);
          },
          onError: (e) => say(e.message, true),
        });
      }}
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

const FINDING = "Finding your location…";
/** A place less exact than this, in metres, could be across the road. */
const NEAR_M = 50;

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
    async ({ draft }: { draft: TipDraft; names: string[] }, idempotencyKey) => {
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
      if (!saved) return { already: false, wrong: "" };
      // The same answer from somebody else is confirmed instead, and the photo isn't for their tip.
      if (!tip && !saved.mine)
        return { already: true, wrong: files.length ? " The photos weren't added." : "" };
      // Each is a photo by itself, not a page of one document.
      const links = [{ kind: "facilityTip" as const, id: saved.id }];
      const wrongs: string[] = [];
      for (const [i, file] of files.entries()) {
        const wrong = await fileScan(client, { type: "photo", links }, [file], `${idempotencyKey}-${i}`);
        if (wrong) wrongs.push(files.length > 1 ? ` ${file.name}:${wrong}` : wrong);
      }
      return { already: false, wrong: wrongs.join("") };
    },
  );
  const answers = TOPICS[form.topic].answers;
  // Only somebody on a trip there, or who was, can be standing at the place.
  const there = tip ? tip.mine && !office : !!to && "trip" in to;
  const locate = () => {
    setFinding(FINDING);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (coords.accuracy > NEAR_M) return setFinding("Your location isn't exact enough. Try outside.");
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
      waiting={finding === FINDING}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { draft: form, names: fileNames(files) },
          {
            onSuccess: ({ already, wrong }) => {
              const done = already ? "Already there, so it was confirmed." : "Tip saved.";
              say(`${done}${wrong}`, !!wrong);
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
          there &&
          "geolocation" in navigator && (
            <button type="button" className="button quiet" disabled={finding === FINDING} onClick={locate}>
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
