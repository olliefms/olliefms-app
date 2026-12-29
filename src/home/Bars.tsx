import type { CSSProperties, ReactNode } from "react";

export interface Bar {
  key: string;
  /** Under the bar. */
  label: string;
  /** Its value in a few characters, over the bar. */
  top: string;
  /** One value for each of `names`, the lowest first. */
  values: number[];
  /** All of it in words, for a pointer over it and for a screen reader. */
  says: string;
}

/** The most bars whose values and days all have room on a phone. */
const ROOM = 7;

/** A value for each stretch of time, as bars. With two kinds in one bar, `names` says which is which. */
export function Bars(props: { title: string; bars: Bar[]; names?: string[]; children?: ReactNode }) {
  const { title, bars, names = [], children } = props;
  const sum = ({ values }: Bar) => values.reduce((a, b) => a + b, 0);
  const most = Math.max(...bars.map(sum), 0);
  if (!most) return null;
  const every = Math.ceil(bars.length / ROOM);
  const peak = bars.findIndex((bar) => sum(bar) === most);
  return (
    <figure className="home-chart">
      <figcaption className="split">
        <h3>{title}</h3>
        {names.length > 1 && (
          <ul className="home-key" aria-hidden="true">
            {names.map((name, i) => (
              <li key={name}>
                <i className={`home-part-${i}`} /> {name}
              </li>
            ))}
          </ul>
        )}
      </figcaption>
      <ol className="home-bars">
        {bars.map((bar, i) => (
          <li key={bar.key} className={i >= bars.length / 2 ? "home-later" : undefined}>
            <span className="home-top" aria-hidden="true">
              {bars.length <= ROOM || i === peak ? bar.top : ""}
            </span>
            <span className="home-bar" aria-hidden="true">
              {bar.values.map((value, part) => (
                <i
                  // biome-ignore lint/suspicious/noArrayIndexKey: the parts are always the same ones
                  key={part}
                  className={`home-part-${part}`}
                  style={{ "--of": value / most } as CSSProperties}
                />
              ))}
            </span>
            <span className="home-day" aria-hidden="true">
              {(bars.length - 1 - i) % every ? "" : bar.label}
            </span>
            <span className="home-says">{bar.says}</span>
          </li>
        ))}
      </ol>
      {children}
    </figure>
  );
}
