import { type ReactNode, useEffect, useRef, useState } from "react";
import { useInstall } from "../app.js";
import { onPaint, shownMode } from "../theme/apply.js";
import { loadProvider, type MapView, type Point, type Scene } from "./provider.js";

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
  onTruck?: (id: string) => void;
  /** Shown over it. */
  children?: ReactNode;
}) {
  const { config } = useInstall();
  const { label, scene, fit, fitKey, about = "", still = false, onTruck } = props;
  const frame = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  const [view, setView] = useState<MapView>();
  const [problem, setProblem] = useState<string>();
  // What was being looked at when somebody moved it.
  const moved = useRef<string>(undefined);
  const looking = useRef(about);
  looking.current = about;
  const press = useRef(onTruck);
  press.current = onTruck;

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let made: MapView | undefined;
    let gone = false;
    const { mapStyle: light, mapStyleDark: dark } = config;
    loadProvider()
      .then((provider) => {
        if (gone) return;
        made = provider.mount(element, {
          style: { light, dark },
          dark: shownMode() === "dark",
          still,
          onTruck: (id) => press.current?.(id),
          onMoved: () => {
            moved.current = looking.current;
          },
          onBackground: (read) => setProblem(read ? undefined : "Map background unavailable."),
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
      view?.fit(points.current, { top: over(".toward"), bottom: over(".chosen-truck") });
    }
  }, [view, fitKey, about]);

  return (
    <section ref={section} className={still ? "map still" : "map"} aria-label={label}>
      <div ref={frame} className="canvas" />
      {problem && (
        <p className="old" role="status">
          {problem}
        </p>
      )}
      {props.children}
    </section>
  );
}
