import type { Result } from "@olliefms/sdk";
import type { CSSProperties } from "react";
import { dress } from "../company.js";
import { type CompanyColors, colorsIn, type Shades, type Shown } from "../theme/company.js";
import type { Mode, Theme } from "../theme/theme.js";
import { logoOn } from "../ui/Brand.js";
import type { Pair } from "./logoColors.js";
import { PREVIEW_FONT } from "./themeFile.js";

type Tablet = Result<"brand.palettes">["palette"]["tablet"];

/** The colors that tell one suggestion from another. */
export const stripOf = ({
  nav,
  button,
  accentSoft,
  background,
}: Pick<Shades, "nav" | "button" | "accentSoft" | "background">) =>
  Object.entries({ nav, button, accentSoft, background });

const PARTS: [keyof Shades, string][] = [
  ["nav", "Menu"],
  ["button", "Button"],
  ["accent", "Mark"],
  ["link", "Link"],
  ["accentSoft", "Row"],
  ["background", "Page"],
];

/** The tablet's own colors for on time and late, which never follow a company (olliefms-cab). */
const TONES = {
  light: { good: "#0e5a47", warning: "#754800" },
  dark: { good: "#7fe0c0", warning: "#ffd48a" },
};

const paint = (colors: Partial<Shown>) =>
  Object.fromEntries(
    Object.entries(colors).map(([name, color]) => [
      `--${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`,
      color,
    ]),
  ) as CSSProperties;

const TRIPS = [
  ["T-2291", "Dallas to Memphis", "R. Ortega", "35 min late", "danger"],
  ["T-2305", "Memphis to Dallas", "S. Sample", "On time", "success"],
  ["T-2310", "Tulsa to Wichita", "P. Moreno", "At risk", "warning"],
];

/** Every app and page that takes the colors, small, with made-up trips in them. */
export function Preview(props: {
  brand: { name: string };
  logo: string | undefined;
  theme: Theme;
  /** Its font is there under the preview's name for it. */
  ownFont: boolean;
  chosen: Pair;
  /** Null: the default colors. */
  colors: CompanyColors | null;
  tablet: Tablet;
  mode: Mode;
  setMode: (mode: Mode) => void;
}) {
  const { brand, logo, theme, ownFont, chosen, colors, tablet, mode, setMode } = props;
  const shades = { light: colorsIn(theme, "light", colors), dark: colorsIn(theme, "dark", colors) };
  const cab = tablet[mode];
  const { mainColor, menuColor } = chosen;
  const mark = logo ? <img src={logo} alt="" /> : <b>{brand.name}</b>;
  const inMenu = logoOn(theme.brand, shades[mode].nav);
  const family = ownFont ? PREVIEW_FONT : theme.font?.family;
  const look = {
    "--radius": `${theme.radius}px`,
    ...(family && { fontFamily: `"${family}", system-ui, sans-serif` }),
  } as CSSProperties;
  return (
    <section className="card preview" aria-labelledby="preview">
      <div className="top">
        <h2 id="preview">Preview</h2>
        <fieldset className="views">
          <legend className="hidden">Preview in</legend>
          {(["light", "dark"] as const).map((one) => (
            <button key={one} type="button" aria-pressed={mode === one} onClick={() => setMode(one)}>
              {one === "light" ? "Light" : "Dark"}
            </button>
          ))}
        </fieldset>
      </div>
      <table className="shades">
        <thead>
          <tr>
            <td />
            {PARTS.map(([name, label]) => (
              <th key={name} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(["light", "dark"] as const).map((one) => (
            <tr key={one}>
              <th scope="row">{one === "light" ? "Light" : "Dark"}</th>
              {PARTS.map(([name]) => (
                <td key={name} title={shades[one][name]}>
                  <i style={{ background: shades[one][name] }} />
                  <span className="hidden">{shades[one][name]}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div
        className="samples"
        role="img"
        aria-label="Sample screens in these colors"
        style={paint(shades[mode])}
      >
        {/* A theme with one mode keeps the office app in it. The other apps have both. */}
        {theme.colors[mode] && (
          <figure className="whole">
            <figcaption>Office</figcaption>
            <div
              className="sample office themed"
              style={look}
              data-navigation={theme.navigation}
              data-density={theme.density}
            >
              <div className="side">
                {inMenu ? <img src={inMenu} alt="" /> : <b>{theme.brand.name}</b>}
                <span className="current">Trips</span>
                <span className="under">Loads</span>
                <span>Map</span>
                <span>Billing</span>
              </div>
              <div className="body">
                <div className="line">
                  <b>Trips</b>
                  <span className="go">New trip</span>
                </div>
                <div className="list">
                  {TRIPS.map(([id, way, who, state, tone], i) => (
                    <div key={id} className={i ? undefined : "here"}>
                      <span className="link">{id}</span>
                      <span>
                        {way} <span className="muted">{who}</span>
                      </span>
                      <b style={{ color: `var(--${tone})` }}>{state}</b>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </figure>
        )}
        <figure className="wide">
          <figcaption>Truck tablet</figcaption>
          <div className="sample cab" style={paint(cab)}>
            <div className="line strap">
              <span>Truck 101 / Sam Sample</span>
              <span style={{ color: TONES.dark.good }}>Location on</span>
            </div>
            <div className="office">
              <div className="side">
                <span className="current">Trip</span>
                <span>Check call</span>
                <span>Hours</span>
              </div>
              <div className="body">
                <div>
                  <span className="go">Next stop</span> <span className="muted">Pickup</span>
                </div>
                <b className="stop-place">Sample Warehouse</b>
                <span style={{ color: TONES[mode].warning }}>Thu 9:00 AM, 12 min late</span>
                <div className="two">
                  <span className="go">Arrive</span>
                  <span className="go quiet">Navigate</span>
                </div>
              </div>
            </div>
          </div>
        </figure>
        <figure>
          <figcaption>Driver app</figcaption>
          <div className="sample">
            <div className="strap">Trip 4471</div>
            <div className="body">
              <div className="list body">
                <span className="muted">Stop 2 of 3</span>
                <b className="stop-place">Northgate Memphis</b>
                <span className="go">Arrived</span>
              </div>
            </div>
          </div>
        </figure>
        <figure className="half">
          <figcaption>Sign-in</figcaption>
          <div className="sample" style={mainColor ? dress(mainColor, menuColor ?? undefined) : undefined}>
            <div className="band" />
            <div className="body">
              {mark}
              <span className="box">Username</span>
              <span className="go">Sign in</span>
            </div>
          </div>
        </figure>
        <figure className="half" style={paint(shades.light)}>
          <figcaption style={paint(shades[mode])}>Customer emails and tracking page</figcaption>
          <div className="sample">
            <div className="body">
              {mark}
              <div className="line">
                <b>Load L-10482</b>
                <span className="soft">In transit</span>
              </div>
              <div className="line">
                <span className="link">Get email updates</span>
                <span className="go">Track load</span>
              </div>
            </div>
          </div>
        </figure>
      </div>
    </section>
  );
}
