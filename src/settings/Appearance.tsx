import type { Body, Result } from "@olliefms/sdk";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { useInstall, useOnline, useTitle } from "../app.js";
import { SHOWN_MS, wearSaved, wearSwitched } from "../company.js";
import { openedOn, useSaveAbout } from "../save.js";
import { installTheme, shownMode } from "../theme/apply.js";
import { type CompanyColors, colorsIn, companyColors } from "../theme/company.js";
import type { Mode, Theme } from "../theme/theme.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { smaller } from "./logo.js";
import { type Pair, readLogo } from "./logoColors.js";
import { Preview, stripOf } from "./Preview.js";
import { COMPANY, LAYOUT, READS, THEME, useCompany, useCompanyChrome, useCompanyTheme } from "./queries.js";
import { dataUrl, facesOf, inBase64, lookOf, readTheme, type ThemeFile } from "./themeFile.js";
import { type Files, folder, unzip } from "./zip.js";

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
/** A theme can be a few megabytes, which take a while on a slow line. */
const SLOW = { timeoutMs: 300_000 };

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

/** A theme that was opened, and not saved yet. */
interface Opened {
  /** Another one of the same name is asked about anew. */
  id: string;
  file: ThemeFile;
  look: Theme;
  /** When the saved theme that it was opened over was changed last. */
  over: string | null;
  faces: FontFace[];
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
  const [opened, setOpened] = useState<Opened>();
  const [problem, setProblem] = useState("");
  const [mode, setMode] = useState<Mode>(shownMode);
  const title = useRef<HTMLHeadingElement>(null);
  const colorsTitle = useRef<HTMLHeadingElement>(null);

  const themes = useCompanyTheme();
  const own = themes.data;
  /** Counts what makes a theme that is still being read unwanted. */
  const turn = useRef(0);
  const [reading, setReading] = useState(false);
  const [theirs] = useState(() => openedOn("theme"));
  useEffect(() => {
    for (const face of opened?.faces ?? []) document.fonts.add(face);
    return () => {
      for (const face of opened?.faces ?? []) document.fonts.delete(face);
    };
  }, [opened]);

  // A server from before palettes keeps a main color, for truck tablets, and nothing else.
  const full = brand.palette !== undefined;
  const saved = pairOf(brand);
  const now = draft?.pair ?? saved;
  const settled = useSettled(now);
  const palettes = usePalettes(settled.mainColor ? settled : DEFAULT, full);
  const tried = palettes.data;
  const kept = useLogoPair(brand.logo);
  const inLogo = picked ? picked.pair : kept;
  const fromLogo = usePalettes(inLogo ?? DEFAULT, full && !!inLogo).data;
  const suggested = [
    ...(inLogo && fromLogo ? [{ name: "logo", ...inLogo, palette: fromLogo.palette }] : []),
    ...(now.mainColor ? (tried?.schemes ?? []) : []).filter((one) => !inLogo || !same(one, inLogo)),
  ];

  const change = (pair: Pair) => setDraft((was) => ({ pair, over: was?.over ?? saved }));
  const chosen = useRef(now.mainColor);
  chosen.current = now.mainColor;
  /** A choice made elsewhere takes away what is half typed in a box. */
  const choose = (pair: Pair) => {
    change(pair);
    setTyped({});
    setProblem("");
  };
  const save = useSaveAbout(
    [...READS, "me", "company"],
    async (
      sent: {
        logo?: Blob;
        theme?: { id: string; file: ThemeFile; over: string | null };
        colors?: { pair: Pair; over: Pair };
      },
      idempotencyKey,
    ) => {
      // All that others may have changed is looked at first: past this, some of it may be saved.
      const { theme, colors } = sent;
      const there = colors && pairOf(await client.brand.get());
      // After a lost answer, the colors found can be the ones that this page sent.
      const done = !colors || !there || same(there, colors.pair);
      if (!done && !same(there, colors.over))
        throw new Error("Someone else changed the colors. Not saved. Press Cancel to see their colors.");
      if (theme)
        await theirs(idempotencyKey, async () => (await client.brand.theme()).updatedAt !== theme.over);
      if (sent.logo) {
        queries.setQueryData(COMPANY, await client.brand.logoSet(sent.logo));
        // Whatever comes of the colors, the logo needn't be sent again.
        setPicked((one) => (one?.file === sent.logo ? undefined : one));
      }
      if (theme) {
        const files = await inBase64(theme.file.files);
        const now = await client.brand.themeSet({ theme: theme.file.theme, files }, SLOW);
        queries.setQueryData(THEME, now);
        dressIn(now.theme);
        setOpened((one) => (one?.id === theme.id ? undefined : one));
      }
      if (done) return;
      const { pair } = colors;
      // Both, so that what is saved is what was previewed. Without a main color there is no menu color either.
      const body: Body<"brand.update"> = { mainColor: pair.mainColor };
      if (full && pair.mainColor) body.menuColor = pair.menuColor;
      queries.setQueryData(COMPANY, await client.brand.update(body));
    },
  );
  /** Puts the theme on this page at once, and asks for it again when every copy of the server has it. */
  function dressIn(raw: unknown) {
    wearSaved(raw, config.server);
    setTimeout(() => void queries.invalidateQueries({ queryKey: ["company"] }), SHOWN_MS);
  }
  const open = async (files: Files | Promise<Files>) => {
    setProblem("");
    setReading(true);
    turn.current += 1;
    const mine = turn.current;
    try {
      const file = await readTheme(await files, brand.displayName);
      const [look, faces] = await Promise.all([lookOf(installTheme(), file), facesOf(file)]);
      if (turn.current !== mine) return;
      setOpened({ id: crypto.randomUUID(), file, look, faces, over: own?.updatedAt ?? null });
      // A company that chose its colors keeps them, and the theme's are one press away.
      if (full && file.colors && !chosen.current) choose(file.colors);
    } catch (error) {
      if (turn.current === mine)
        setProblem(`The theme can't be used. ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (turn.current === mine) setReading(false);
    }
  };
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    // The same file chosen again counts as another try.
    e.target.value = "";
    if (!chosen || save.isPending) return;
    setProblem("");
    try {
      const small = await smaller(chosen);
      const src = await dataUrl(small);
      const pair = full ? await readLogo(small) : null;
      setPicked({ file: small, src, pair });
      if (pair) choose(pair);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const clean =
    !picked && !opened && same(now, saved) && typed.main === undefined && typed.menu === undefined;
  const logo = picked?.src ?? (brand.logo ? new URL(brand.logo.url, config.server).href : undefined);
  const wrong = problem || save.error?.message;
  const standard = colorsIn(theme, shownMode(), null);
  const colors: CompanyColors | null = now.mainColor && tried ? companyColors(tried) : null;
  return (
    <form
      className="appearance"
      onSubmit={(e) => {
        e.preventDefault();
        if (clean || reading) return;
        setProblem("");
        save.mutate(
          {
            ...(picked ? { logo: picked.file } : {}),
            ...(opened ? { theme: { id: opened.id, file: opened.file, over: opened.over } } : {}),
            ...(draft ? { colors: draft } : {}),
          },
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
            disabled={(clean && !reading) || save.isPending}
            onClick={() => {
              turn.current += 1;
              setReading(false);
              setPicked(undefined);
              setOpened(undefined);
              setDraft(undefined);
              setTyped({});
              setProblem("");
              save.reset();
              title.current?.focus();
            }}
          >
            Cancel
          </button>
          <button type="submit" className="button" disabled={clean || reading || !online || save.isPending}>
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
              {full && inLogo && !same(inLogo, now) && (
                <button
                  type="button"
                  className="button quiet"
                  onClick={() => {
                    choose(inLogo);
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
          {own === undefined && themes.error && (
            <section className="card">
              <Reading query={themes} what="The theme">
                {null}
              </Reading>
            </section>
          )}
          {own?.available && (
            <ThemeCard
              saved={own.theme}
              opened={opened}
              open={open}
              colors={
                full && opened?.file.colors && !same(opened.file.colors, now) ? opened.file.colors : null
              }
              choose={(pair) => {
                choose(pair);
                colorsTitle.current?.focus();
              }}
              remove={async () => {
                const there = await client.brand.theme();
                // None there: this page's own request may have done it, and its answer was lost.
                if (there.theme && there.updatedAt !== own.updatedAt)
                  throw new Error("Someone else changed the theme. It wasn't removed.");
                await client.brand.themeRemove();
                dressIn(null);
              }}
            />
          )}
          <LayoutCard />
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
            theme={opened?.look ?? theme}
            ownFont={!!opened?.faces.length}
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

/** The app's name, menu logo, font and shape, from a folder or ZIP file that somebody made. */
function ThemeCard(props: {
  saved: { name: string; publisher?: string; version?: string } | null;
  opened: Opened | undefined;
  open: (files: Files | Promise<Files>) => Promise<void>;
  /** The opened theme's own colors, while others are chosen. */
  colors: Pair | null;
  choose: (pair: Pair) => void;
  remove: () => Promise<void>;
}) {
  const { saved, opened, open, colors, choose, remove } = props;
  const zip = useRef<HTMLInputElement>(null);
  const whole = useRef<HTMLInputElement>(null);
  const shown = opened?.file.theme ?? saved;
  const take = (e: ChangeEvent<HTMLInputElement>, read: (chosen: File[]) => Files | Promise<Files>) => {
    const chosen = [...(e.target.files ?? [])];
    e.target.value = "";
    if (chosen.length) void open(read(chosen));
  };
  return (
    <section className="card" aria-labelledby="theme">
      <h2 id="theme">Theme</h2>
      <p role="status">
        {shown ? `${shown.name} ${shown.version ?? ""}` : "Default look"}
        {shown?.publisher && <span className="muted"> by {shown.publisher}</span>}
      </p>
      <input
        ref={zip}
        type="file"
        className="hidden"
        aria-label="Theme ZIP file"
        tabIndex={-1}
        accept=".zip,application/zip"
        onChange={(e) => take(e, ([file]) => unzip(file as File))}
      />
      <input
        ref={whole}
        type="file"
        className="hidden"
        aria-label="Theme folder"
        tabIndex={-1}
        webkitdirectory=""
        onChange={(e) => take(e, folder)}
      />
      {opened?.faces.length ? (
        <label className="check">
          <input key={opened.id} type="checkbox" required />
          <span>Our font license allows use on websites</span>
        </label>
      ) : null}
      <div className="actions">
        <button type="button" className="button quiet" onClick={() => zip.current?.click()}>
          Upload ZIP
        </button>
        <button type="button" className="button quiet" onClick={() => whole.current?.click()}>
          Upload folder
        </button>
        {colors && (
          <button type="button" className="button quiet" onClick={() => choose(colors)}>
            Use theme colors
          </button>
        )}
        {saved && !opened && (
          <Opens
            sheet={(close) => (
              <Sure
                title="Go back to the default look?"
                submit="Remove theme"
                dismiss="Cancel"
                words="Your logo and colors stay."
                done="Theme removed."
                change={remove}
                reads={READS}
                close={close}
              />
            )}
          >
            Default look
          </Opens>
        )}
      </div>
      <p className="muted">
        App name, menu logo, font and layout.{" "}
        <a href="https://github.com/olliefms/olliefms-app/blob/main/docs/themes.md">Make a theme</a>
      </p>
    </section>
  );
}

/** The menu and bars that a module draws for this company. Whoever runs the server chooses it, being code. */
function LayoutCard() {
  const { data: own } = useCompanyChrome();
  const { chrome, chromeProblem, config, session } = useInstall();
  const queries = useQueryClient();
  if (!own) return null;
  const shown = chrome?.at === new URL(own.path, location.origin).href ? chrome : undefined;
  const turn = async (on: boolean) => {
    const { chrome: now } = await session.client.settings.chrome.update({ on });
    queries.setQueryData(LAYOUT, now);
    wearSwitched(now?.on ? now.path : null, config.server);
    setTimeout(() => void queries.invalidateQueries({ queryKey: ["company"] }), SHOWN_MS);
  };
  return (
    <section className="card" aria-labelledby="layout">
      <h2 id="layout">Custom layout</h2>
      <p role="status">
        {own.on ? "On" : "Off"}
        {own.on && shown && (
          <span className="muted">
            , {shown.name} {shown.version} by {shown.publisher}
          </span>
        )}
      </p>
      {own.on && !shown && chromeProblem && <p className="problem">Couldn't be loaded: {chromeProblem}</p>}
      <div className="actions">
        <Opens
          sheet={(close) => (
            <Sure
              title={own.on ? "Turn off the custom layout?" : "Turn on the custom layout?"}
              submit={own.on ? "Turn off" : "Turn on"}
              dismiss="Cancel"
              words={`Everyone gets ${own.on ? (config.chrome ? "the server's usual" : "the standard") : "your company's own"} menu and bars within 5 minutes.`}
              done={own.on ? "Custom layout turned off." : "Custom layout turned on."}
              change={() => turn(!own.on)}
              reads={[]}
              close={close}
            />
          )}
        >
          {own.on ? "Turn off" : "Turn on"}
        </Opens>
      </div>
    </section>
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
