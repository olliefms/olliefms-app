import type { Body, Result } from "@olliefms/sdk";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { useInstall, useOnline, useTitle } from "../app.js";
import { useSaveAbout } from "../save.js";
import { shownMode } from "../theme/apply.js";
import { type CompanyColors, colorsIn, companyColors } from "../theme/company.js";
import type { Mode } from "../theme/theme.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { smaller } from "./logo.js";
import { type Pair, readLogo } from "./logoColors.js";
import { Preview, stripOf } from "./Preview.js";
import { COMPANY, READS, useCompany } from "./queries.js";

const COLOR = "#?[0-9a-fA-F]{6}";
const isColor = (typed: string) => new RegExp(`^${COLOR}$`).test(typed);
/** With the # that people leave out. */
const colorOf = (typed: string) => (typed.startsWith("#") ? typed : `#${typed}`).toLowerCase();

const COLORS: [name: string, color: string][] = [
  ["Red", "#d3202f"],
  ["Maroon", "#8c1d2c"],
  ["Orange", "#ee7420"],
  ["Amber", "#ffb81c"],
  ["Yellow", "#ffd400"],
  ["Lime", "#7ab800"],
  ["Green", "#1f8a3f"],
  ["Teal", "#0b8a83"],
  ["Sky", "#1d9bd8"],
  ["Blue", "#1c62d1"],
  ["Navy", "#1f3a77"],
  ["Purple", "#6a3fb5"],
  ["Pink", "#d6388b"],
  ["Gray", "#5b6670"],
];
const NAMES: Record<string, string> = {
  logo: "From logo",
  deep: "Deep",
  same: "Bold",
  charcoal: "Charcoal",
  navy: "Navy",
  blend: "Blend",
  contrast: "Contrast",
};
/** What the driver app and the truck tablet look like for a company without colors. */
const DEFAULT: Pair = { mainColor: "#0e5a47", menuColor: "#0d3b30" };
/** A color picker says every shade that the pointer passes. */
const PAUSE_MS = 150;

type Brand = Result<"brand.get">;
const pairOf = (brand: Brand): Pair => ({
  mainColor: brand.mainColor,
  menuColor: brand.menuColor ?? null,
});
const same = (a: Pair, b: Pair) => a.mainColor === b.mainColor && a.menuColor === b.menuColor;

/** What the server makes of two colors, and the menu colors it suggests with the first. */
function usePalettes({ mainColor, menuColor }: Pair, enabled: boolean) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["palettes", mainColor, menuColor],
    enabled: enabled && !!mainColor,
    staleTime: Number.POSITIVE_INFINITY,
    placeholderData: keepPreviousData,
    queryFn: () => client.brand.palettes({ mainColor: mainColor ?? "", ...(menuColor ? { menuColor } : {}) }),
  });
}

function useSettled(now: Pair): Pair {
  const [settled, setSettled] = useState(now);
  const { mainColor, menuColor } = now;
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ mainColor, menuColor }), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [mainColor, menuColor]);
  return settled;
}

/** The colors of the logo that is saved. None where the browser may not read it. */
function useLogoPair(logo: Brand["logo"]) {
  const { server } = useInstall().config;
  return useQuery({
    queryKey: ["logo-colors", logo?.url],
    enabled: !!logo,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    queryFn: async () => {
      // Not the copy that the page shows: kept from before a server let its pixels be read, it can't be.
      const res = await fetch(new URL(logo?.url ?? "", server), { cache: "reload" });
      return res.ok ? readLogo(await res.blob()) : null;
    },
  }).data;
}

export function Appearance() {
  const query = useCompany();
  useTitle("Appearance");
  if (query.data) return <Designer brand={query.data} />;
  return (
    <>
      <h1>Appearance</h1>
      <Reading query={query} what="Appearance">
        {null}
      </Reading>
    </>
  );
}

interface Picked {
  file: Blob;
  src: string;
  pair: Pair | null;
}

function Designer({ brand }: { brand: Brand }) {
  const { config, session, theme } = useInstall();
  const { client } = session;
  const online = useOnline();
  const queries = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked>();
  /** The colors chosen, and the saved ones that they were chosen over. */
  const [draft, setDraft] = useState<{ pair: Pair; over: Pair }>();
  const [typed, setTyped] = useState<{ main?: string | undefined; menu?: string | undefined }>({});
  const [problem, setProblem] = useState("");
  const [mode, setMode] = useState<Mode>(shownMode);
  const title = useRef<HTMLHeadingElement>(null);
  const colorsTitle = useRef<HTMLHeadingElement>(null);

  // A server from before palettes keeps a main color, for truck tablets, and nothing else.
  const full = brand.palette !== undefined;
  const saved = pairOf(brand);
  const now = draft?.pair ?? saved;
  const settled = useSettled(now);
  const palettes = usePalettes(settled.mainColor ? settled : DEFAULT, full);
  const tried = palettes.data;
  const kept = useLogoPair(brand.logo);
  const own = picked ? picked.pair : kept;
  const fromLogo = usePalettes(own ?? DEFAULT, full && !!own).data;
  const suggested = [
    ...(own && fromLogo ? [{ name: "logo", ...own, palette: fromLogo.palette }] : []),
    ...(now.mainColor ? (tried?.schemes ?? []) : []).filter((one) => !own || !same(one, own)),
  ];

  const change = (pair: Pair) => setDraft({ pair, over: draft?.over ?? saved });
  /** A choice made elsewhere takes away what is half typed in a box. */
  const choose = (pair: Pair) => {
    change(pair);
    setTyped({});
    setProblem("");
  };
  const save = useSaveAbout(
    [...READS, "me", "company"],
    async (sent: { logo?: Blob; colors?: { pair: Pair; over: Pair } }) => {
      if (sent.logo) {
        queries.setQueryData(COMPANY, await client.brand.logoSet(sent.logo));
        // Whatever comes of the colors, the logo needn't be sent again.
        setPicked((one) => (one?.file === sent.logo ? undefined : one));
      }
      if (!sent.colors) return;
      const { pair, over } = sent.colors;
      const there = pairOf(await client.brand.get());
      // After a lost answer, the colors found can be the ones that this page sent.
      if (same(there, pair)) return;
      if (!same(there, over))
        throw new Error("Someone else changed the colors. Not saved. Press Cancel to see their colors.");
      // Both, so that what is saved is what was previewed. Without a main color there is no menu color either.
      const body: Body<"brand.update"> = { mainColor: pair.mainColor };
      if (full && pair.mainColor) body.menuColor = pair.menuColor;
      queries.setQueryData(COMPANY, await client.brand.update(body));
    },
  );
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    // The same file chosen again counts as another try.
    e.target.value = "";
    if (!chosen || save.isPending) return;
    setProblem("");
    try {
      const small = await smaller(chosen);
      const src = await new Promise<string>((done, failed) => {
        const reader = new FileReader();
        reader.onload = () => done(String(reader.result));
        reader.onerror = () => failed(new Error("This image can't be opened."));
        reader.readAsDataURL(small);
      });
      const pair = full ? await readLogo(small) : null;
      setPicked({ file: small, src, pair });
      if (pair) choose(pair);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const clean = !picked && same(now, saved) && typed.main === undefined && typed.menu === undefined;
  const logo = picked?.src ?? (brand.logo ? new URL(brand.logo.url, config.server).href : undefined);
  const wrong = problem || save.error?.message;
  const standard = colorsIn(theme, shownMode(), null);
  const colors: CompanyColors | null = now.mainColor && tried ? companyColors(tried) : null;
  return (
    <form
      className="appearance"
      onSubmit={(e) => {
        e.preventDefault();
        if (clean) return;
        setProblem("");
        save.mutate(
          { ...(picked ? { logo: picked.file } : {}), ...(draft ? { colors: draft } : {}) },
          {
            onSuccess: () => {
              setDraft(undefined);
              setTyped({});
              say("Appearance saved.");
            },
          },
        );
      }}
    >
      <div className="top">
        <h1 ref={title} tabIndex={-1}>
          Appearance
        </h1>
        <div className="actions">
          <button
            type="button"
            className="button quiet"
            disabled={clean || save.isPending}
            onClick={() => {
              setPicked(undefined);
              setDraft(undefined);
              setTyped({});
              setProblem("");
              save.reset();
              title.current?.focus();
            }}
          >
            Cancel
          </button>
          <button type="submit" className="button" disabled={clean || !online || save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      {wrong && (
        <p className="problem" role="alert">
          {wrong}
        </p>
      )}
      {/* What is being saved is what was chosen when Save was pressed. */}
      <div className="designer" inert={save.isPending}>
        <div>
          <section className="card" aria-labelledby="logo">
            <h2 id="logo">Logo</h2>
            {logo ? (
              // On white, as on an invoice and in an email.
              <p className="logo">
                <img src={logo} alt={`${brand.name}'s logo`} />
              </p>
            ) : (
              <p>No logo</p>
            )}
            <input
              ref={file}
              type="file"
              className="hidden"
              aria-label="Your logo"
              tabIndex={-1}
              accept="image/png,image/jpeg,image/webp"
              onChange={pick}
            />
            <div className="actions">
              <button type="button" className="button quiet" onClick={() => file.current?.click()}>
                {logo ? "Replace" : "Upload logo"}
              </button>
              {full && own && !same(own, now) && (
                <button
                  type="button"
                  className="button quiet"
                  onClick={() => {
                    choose(own);
                    colorsTitle.current?.focus();
                  }}
                >
                  Use logo colors
                </button>
              )}
              {brand.logo && !picked && (
                <Opens
                  sheet={(close) => (
                    <Sure
                      title="Remove your logo?"
                      submit="Remove"
                      dismiss="Cancel"
                      words="Your company name is shown instead."
                      done="Logo removed."
                      change={() => client.brand.logoRemove()}
                      reads={[...READS, "me", "company"]}
                      close={close}
                    />
                  )}
                >
                  Remove
                </Opens>
              )}
            </div>
            <p className="muted">PNG, JPEG or WebP.</p>
          </section>
          <section className="card" aria-labelledby="colors">
            <h2 id="colors" ref={colorsTitle} tabIndex={-1}>
              Colors
            </h2>
            <ColorBox
              label="Main color"
              typed={typed.main}
              setTyped={(main) => setTyped(main === "" ? { main } : { ...typed, main })}
              color={now.mainColor}
              shown={standard.button}
              none="Default"
              change={(mainColor) => change({ mainColor, menuColor: mainColor && now.menuColor })}
            />
            <div className="dots">
              {COLORS.map(([name, color]) => (
                <button
                  key={color}
                  type="button"
                  title={name}
                  aria-label={name}
                  aria-pressed={now.mainColor === color}
                  style={{ background: color }}
                  onClick={() => choose({ mainColor: color, menuColor: null })}
                />
              ))}
            </div>
            {full && suggested.length > 0 && (
              <fieldset className="schemes">
                <legend>Palettes</legend>
                <div>
                  {" "}
                  {suggested.map(({ name, mainColor, menuColor, palette }) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={same({ mainColor, menuColor }, now)}
                      // While a new color's are on their way, these are still the last one's.
                      disabled={name !== "logo" && mainColor !== now.mainColor}
                      onClick={() => choose({ mainColor, menuColor })}
                    >
                      <span className="strip">
                        {stripOf(palette.light).map(([part, color]) => (
                          <i key={part} style={{ background: color }} />
                        ))}
                      </span>
                      {NAMES[name] ?? name}
                    </button>
                  ))}
                </div>{" "}
              </fieldset>
            )}
            {full && (
              <ColorBox
                label="Menu color"
                typed={typed.menu}
                setTyped={(menu) => setTyped({ ...typed, menu })}
                color={now.menuColor}
                shown={(colors?.light ?? standard).nav}
                none="Auto"
                disabled={!now.mainColor}
                change={(menuColor) => change({ ...now, menuColor })}
              />
            )}
            <button
              type="button"
              className="button quiet"
              disabled={!now.mainColor}
              onClick={() => {
                choose({ mainColor: null, menuColor: null });
                colorsTitle.current?.focus();
              }}
            >
              Default colors
            </button>
          </section>
        </div>
        {full && !tried && palettes.error && (
          <section className="card preview">
            <Reading query={palettes} what="The preview">
              {null}
            </Reading>
          </section>
        )}
        {full && tried && (
          <Preview
            brand={brand}
            logo={logo}
            theme={theme}
            chosen={now}
            colors={colors}
            tablet={tried.palette.tablet}
            mode={mode}
            setMode={setMode}
          />
        )}
      </div>
    </form>
  );
}

/** A color to pick or to type. Emptied, it is the default again. */
function ColorBox(props: {
  label: string;
  color: string | null;
  /** What it comes to while none is chosen. */
  shown: string;
  none: string;
  disabled?: boolean;
  /** What is in the box while it isn't a color. */
  typed: string | undefined;
  setTyped: (typed: string | undefined) => void;
  change: (color: string | null) => void;
}) {
  const { label, color, shown, none, disabled = false, typed, setTyped, change } = props;
  const wrong = useId();
  const [left, setLeft] = useState(false);
  const bad = left && !!typed?.trim() && !isColor(typed.trim());
  return (
    <div className="field color-box">
      {/* In the label's place: a line of its own would move what is about to be pressed. */}
      {bad ? (
        <span className="wrong" id={wrong}>
          Not a color
        </span>
      ) : (
        <span aria-hidden="true">{label}</span>
      )}
      <span className="color">
        <input
          type="color"
          aria-label={`Pick ${label.toLowerCase()}`}
          disabled={disabled}
          value={color ?? shown}
          onChange={(e) => {
            setTyped(undefined);
            change(e.target.value);
          }}
        />
        <input
          aria-label={label}
          disabled={disabled}
          pattern={`\\s*${COLOR}\\s*`}
          title="A color such as #1f5fbf"
          placeholder={none}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={bad || undefined}
          aria-describedby={bad ? wrong : undefined}
          value={typed ?? color ?? ""}
          onChange={(e) => {
            const value = e.target.value;
            setLeft(false);
            setTyped(value);
            if (!value.trim()) change(null);
            else if (isColor(value.trim())) change(colorOf(value.trim()));
          }}
          onBlur={() => {
            setLeft(true);
            if (typed !== undefined && (!typed.trim() || isColor(typed.trim()))) setTyped(undefined);
          }}
        />
      </span>
    </div>
  );
}
