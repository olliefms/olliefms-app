import { type ReactNode, useEffect, useRef, useState } from "react";
import { useInstall } from "../app.js";
import { onPaint, shownMode } from "../theme/apply.js";
import { Glyph } from "../ui/Glyph.js";
import { type Background, loadProvider, type MapView, type Point, type Scene } from "./provider.js";

/**
 * A map with the install's provider. `fit` moves it when `about` changes, and when `fitKey` does until the reader
 * moves it: from then on it is theirs.
 */
export function MapFrame(props: {
  label: string;
  scene: Scene;
  fit: Point[];
  fitKey: string;
  /** What is being looked at. */
  about?: string;
  still?: boolean;
  /** One place, where photos from the air show its yard. */
  yard?: boolean;
  onTruck?: (id: string) => void;
  /** Shown over it. */
  children?: ReactNode;
}) {
  const { config } = useInstall();
  const { label, scene, fit, fitKey, about = "", still = false, yard = false, onTruck } = props;
  const frame = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  const [view, setView] = useState<MapView>();
  const [problem, setProblem] = useState<string>();
  // What was being looked at when somebody moved it.
  const moved = useRef<string>(undefined);
  const looking = useRef(about);
  looking.current = about;
  // A picture of a whole trip is too far off for photos to help.
  const has = !!config.mapStyleAerial && (!still || yard);
  const key = yard ? "olliefms.aerial.yard" : "olliefms.aerial";
  const [aerial, setAerial] = useState(() => has && localStorage.getItem(key) === "1");
  const near = yard && aerial;
  const first = useRef(aerial);
  const [background, setBackground] = useState<Background>("there");
  const press = useRef(onTruck);
  press.current = onTruck;

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let made: MapView | undefined;
    let gone = false;
    const { mapStyle: light, mapStyleDark: dark, mapStyleAerial } = config;
    loadProvider()
      .then((provider) => {
        if (gone) return;
        made = provider.mount(element, {
          style: { light, dark, aerial: mapStyleAerial },
          dark: shownMode() === "dark",
          aerial: first.current,
          still,
          onTruck: (id) => press.current?.(id),
          onMoved: () => {
            moved.current = looking.current;
          },
          onBackground: setBackground,
        });
        setView(made);
      })
      .catch((e) => {
        console.warn(e);
        if (!gone) setProblem("This browser can't show the map. Use the list.");
      });
    const stop = onPaint(() => made?.setDark(shownMode() === "dark"));
    return () => {
      gone = true;
      stop();
      made?.destroy();
      setView(undefined);
    };
  }, [config, still]);

  useEffect(() => {
    first.current = aerial;
    view?.setAerial(aerial);
  }, [view, aerial]);
  useEffect(() => view?.draw(scene), [view, scene]);
  const points = useRef(fit);
  points.current = fit;
  useEffect(() => {
    if (moved.current !== about) moved.current = undefined;
    if (fitKey && moved.current === undefined) {
      const over = (name: string) => {
        const element = section.current?.parentElement?.querySelector<HTMLElement>(name);
        return element && getComputedStyle(element).position === "absolute" ? element.offsetHeight + 8 : 0;
      };
      // The pane beside a large map lies over it where there is no room for both.
      view?.fit(points.current, { top: over(".toward"), bottom: over(".chosen-truck") }, near);
    }
  }, [view, fitKey, about, near]);

  return (
    <section
      ref={section}
      className={`map${still ? " still" : ""}${aerial ? " photos" : ""}`}
      aria-label={label}
    >
      <div ref={frame} className="canvas" />
      {has && !problem && (
        <button
          type="button"
          className="button aerial"
          aria-pressed={aerial}
          onClick={() => {
            localStorage.setItem(key, aerial ? "0" : "1");
            setBackground("there");
            setAerial(!aerial);
          }}
        >
          <Glyph>Aerial photos</Glyph>
        </button>
      )}
      {(problem || background !== "there") && (
        <p className="old" role="status">
          {problem ??
            (background === "loading"
              ? "Loading photos…"
              : background === "partial"
                ? "Some photos didn't load."
                : aerial
                  ? "Aerial photos unavailable here."
                  : "Map background unavailable.")}
        </p>
      )}
      {props.children}
    </section>
  );
}
