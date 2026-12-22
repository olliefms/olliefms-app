import { useEffect, useRef, useState } from "react";
import { useInstall } from "../app.js";
import { onPaint, shownMode } from "../theme/apply.js";
import { loadProvider, type MapView, type Point, type Scene } from "./provider.js";

/** A map with the install's provider. `fit` moves it whenever `fitKey` changes, and otherwise leaves it to the reader. */
export function MapFrame(props: {
  label: string;
  scene: Scene;
  fit: Point[];
  fitKey: string;
  still?: boolean;
  onTruck?: (id: string) => void;
}) {
  const { config } = useInstall();
  const { label, scene, fit, fitKey, still = false, onTruck } = props;
  const frame = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<MapView>();
  const [problem, setProblem] = useState<string>();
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
          onBackground: (read) =>
            setProblem(read ? undefined : "The map's background can't be read right now."),
        });
        setView(made);
      })
      .catch((e) => {
        console.warn(e);
        if (!gone) setProblem("This browser can't show the map right now. The list has the same trucks.");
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
    if (fitKey) view?.fit(points.current);
  }, [view, fitKey]);

  return (
    <section className={still ? "map still" : "map"} aria-label={label}>
      <div ref={frame} className="canvas" />
      {problem && (
        <p className="old" role="status">
          {problem}
        </p>
      )}
    </section>
  );
}
