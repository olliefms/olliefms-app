import { OllieApiError, OllieAuthError } from "@olliefms/sdk";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router";
import { AccountingSection } from "./accounting/AccountingSection.js";
import type { Me, Session } from "./auth/session.js";
import { BillingSection } from "./billing/BillingSection.js";
import type { Chrome } from "./chrome/chrome.js";
import { onChrome, usedChrome } from "./chrome/used.js";
import { ask, useCompany } from "./company.js";
import { ComplianceSection } from "./compliance/ComplianceSection.js";
import type { AppConfig } from "./config.js";
import { CustomersSection } from "./customers/CustomersSection.js";
import { DocumentsSection } from "./documents/DocumentsSection.js";
import { ExpensesSection } from "./expenses/ExpensesSection.js";
import { ClosedPage } from "./export/ClosedPage.js";
import { isSuspended, noteClosed, renewalRefused, SUSPENDED } from "./export/closed.js";
import { useDownloadsEnd } from "./export/Export.js";
import type { Extension } from "./extensions/extensions.js";
import { ExtensionPage } from "./extensions/Frame.js";
import { FacilitiesSection } from "./facilities/FacilitiesSection.js";
import { can } from "./features/model.js";
import { Switched } from "./features/Switched.js";
import { forgetOff, noteSwitched } from "./features/switching.js";
import { FleetSection } from "./fleet/FleetSection.js";
import { FuelTaxSection } from "./fueltax/FuelTaxSection.js";
import { HomePage } from "./home/HomePage.js";
import { bringBack, keepCopy } from "./kept.js";
import { useLive } from "./live.js";
import { LoadsSection } from "./loads/LoadsSection.js";
import { LoadsTrip } from "./loads/LoadsTrip.js";
import { MaintenanceSection } from "./maintenance/MaintenanceSection.js";
import { MapPage } from "./map/MapPage.js";
import { MeSection } from "./me/MeSection.js";
import { NoticesSection, OpenNotice, useOpened } from "./notices/NoticesSection.js";
import { useNoticesLive } from "./notices/queries.js";
import { About } from "./pages/About.js";
import { Account } from "./pages/Account.js";
import { Notice, SignedOut, Suspended } from "./pages/SignedOut.js";
import { PaySection } from "./pay/PaySection.js";
import { tell } from "./problem.js";
import { refused } from "./save.js";
import {
  homeSection,
  keepSection,
  SECTIONS,
  type Section as SectionEntry,
  sectionsFor,
  sectionsWithPast,
} from "./sections.js";
import { SettingsSection } from "./settings/SettingsSection.js";
import { Shell } from "./shell/Shell.js";
import { UpdateNotice } from "./shell/UpdateNotice.js";
import { onPaint, wearCompany, wornTheme } from "./theme/apply.js";
import type { Theme } from "./theme/theme.js";
import { MINUTE, setHere } from "./time.js";
import { TripsSection } from "./trips/TripsSection.js";

export interface Install {
  config: AppConfig;
  /** The company's own over the install's, as the page has it on now. */
  theme: Theme;
  /** Why the install's own theme was not used, and why the company's was not. */
  themeProblem?: string;
  companyThemeProblem?: string;
  session: Session;
  /** The install's own widgets and screens, and why its list was not used. */
  extensions?: Extension[];
  extensionsProblem?: string;
  /** The module that draws the bars or menu, and why its description was not used. */
  chrome?: Chrome;
  chromeProblem?: string;
}

const InstallContext = createContext<Install | undefined>(undefined);
export function useInstall(): Install {
  const install = useContext(InstallContext);
  if (!install) throw new Error("useInstall outside the app");
  return install;
}

const MeContext = createContext<Me | undefined>(undefined);
/** Who is signed in. Only for pages inside the signed-in frame. */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside the signed-in app");
  return me;
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (changed) => {
      addEventListener("online", changed);
      addEventListener("offline", changed);
      return () => {
        removeEventListener("online", changed);
        removeEventListener("offline", changed);
      };
    },
    () => navigator.onLine,
  );
}

/** Sets the tab's title, and moves a screen reader to the new page's heading. */
export function useTitle(title: string) {
  const { theme } = useInstall();
  useEffect(() => {
    document.title = `${title} · ${theme.brand.name}`;
  }, [title, theme]);
}

/** What signing out without the server leaves behind. */
export const ONLY_HERE =
  "Signing out on this device only can leave your session open. Avoid it on a shared computer.";

const overBecause = (e: unknown) =>
  (e instanceof OllieAuthError && e.signedOut) || (e instanceof OllieApiError && e.status === 401);

function Pages({ signInProblem, signInNow }: { signInProblem?: string; signInNow?: boolean }) {
  const { session, config } = useInstall();
  const signedIn = useSyncExternalStore(session.onChange, session.signedIn);
  const [ended, setEnded] = useState(false);
  // Once: whoever signs out later in this page stays signed out.
  const [now] = useState(() => ({ due: !!signInNow }));
  const location = useLocation();
  const queries = useQueryClient();
  const here = location.pathname + location.search + location.hash;
  const me = useQuery({
    queryKey: ["me"],
    enabled: signedIn,
    // Kept as an answer, not as an error: an error is forgotten while it is asked again, and the app would open.
    queryFn: async (): Promise<Me | typeof SUSPENDED> => {
      try {
        const now = await session.readMe();
        forgetOff(queries, now);
        return now;
      } catch (e) {
        if (isSuspended(e) || (renewalRefused(e) && (await ask(config.server)) === SUSPENDED))
          return SUSPENDED;
        throw e;
      }
    },
    retry: false, // the SDK has already tried again
    // Somebody may be switching the account back on in another window, or a feature off.
    refetchInterval: ({ state }) => {
      const last = state.data ?? session.lastMe();
      return last === SUSPENDED || last?.company?.status === "closed" ? MINUTE : 5 * MINUTE;
    },
  });
  // The company's theme and its chrome module come with the answer (`ask`), and can change while the app is open.
  useCompany(5 * MINUTE);
  const over = signedIn && overBecause(me.error);
  useEffect(() => {
    if (!over) return;
    setEnded(true);
    session.forget(true);
  }, [over, session]);
  // The page before sign-in has the company's colors in its own way. While nobody is known yet, what is on stays.
  const inside = signedIn && !over;
  const brand = inside && me.data !== SUSPENDED ? (me.data ?? session.lastMe())?.brand : undefined;
  useLayoutEffect(() => {
    if (brand || !inside) wearCompany(brand);
  }, [brand, inside]);

  if (!signedIn || over)
    return (
      <Routes>
        <Route path="/about" element={<About />} />
        <Route
          path="*"
          element={<SignedOut returnTo={here} ended={ended || over} problem={signInProblem} now={now} />}
        />
      </Routes>
    );

  if (me.data === SUSPENDED)
    return (
      <Routes>
        <Route path="/about" element={<About alone />} />
        <Route
          path="*"
          element={
            <Suspended>
              <div className="actions">
                <button
                  type="button"
                  className="button"
                  disabled={me.isFetching}
                  onClick={() => me.refetch()}
                >
                  Check again
                </button>
                <button type="button" className="button quiet" onClick={() => session.forget()}>
                  Sign out on this device only
                </button>
              </div>
            </Suspended>
          }
        />
      </Routes>
    );

  // Opens at once as the person it last knew, connected or not. The server still checks every request.
  const who: Me | undefined = me.data ?? session.lastMe();
  if (!who)
    return (
      <Routes>
        <Route path="/about" element={<About />} />
        <Route
          path="*"
          element={
            me.error ? (
              <Notice title="The server can't be reached">
                <p>Check your connection, then try again. {me.error.message}</p>
                <p>{ONLY_HERE}</p>
                <div className="actions">
                  <button type="button" className="button" onClick={() => me.refetch()}>
                    Try again
                  </button>
                  <button type="button" className="button quiet" onClick={() => session.forget()}>
                    Sign out on this device only
                  </button>
                </div>
              </Notice>
            ) : (
              <Notice title="Opening…" />
            )
          }
        />
      </Routes>
    );
  // Nothing else is asked of the server, which would refuse it. What this browser keeps stays for when it opens again.
  if (who.company?.status === "closed")
    return (
      <MeContext value={who}>
        <Routes>
          <Route path="/about" element={<About alone />} />
          <Route path="*" element={<ClosedPage />} />
        </Routes>
      </MeContext>
    );
  return <SignedIn me={who} stale={me.error !== null} retry={() => me.refetch()} />;
}

function SignedIn({ me, stale, retry }: { me: Me; stale: boolean; retry: () => void }) {
  const theirs = sectionsFor(me);
  const readable = sectionsWithPast(me);
  const home = homeSection(me, navigator.onLine);
  const { session } = useInstall();
  const queries = useQueryClient();
  useEffect(() => keepCopy(queries, session.signInId), [queries, session]);
  useLive(me);
  useNoticesLive(me);
  useOpened();
  // Set before anything below shows a time, and all of it anew when the person chooses another zone.
  const zone = me.preferences?.timeZone ?? null;
  setHere(zone);
  return (
    <MeContext value={me} key={zone}>
      <Shell me={me} sections={theirs} stale={stale} retry={retry}>
        <Routes>
          <Route
            path="/"
            element={home ? <Navigate to={`/${home.id}`} replace /> : <NothingYet past={readable} />}
          />
          {SECTIONS.map((section) => (
            <Route
              key={section.id}
              path={`/${section.id}/*`}
              element={
                theirs.some(({ id }) => id === section.id) ? (
                  <Section section={section} />
                ) : readable.some(({ id }) => id === section.id) ? (
                  <Section section={section} past />
                ) : section.id === "loads" && can(me, "loads.get") && can(me, "trips.list") ? (
                  <LoadsTrip />
                ) : (
                  <NotYours />
                )
              }
            />
          ))}
          {can(me, "notifications.list") && <Route path="/notifications/*" element={<NoticesSection />} />}
          <Route path="/x/:id" element={<ExtensionPage />} />
          <Route path="/open" element={<OpenNotice />} />
          <Route path="/account" element={<Account me={me} />} />
          <Route path="/about" element={<About />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Shell>
    </MeContext>
  );
}

function Section({ section, past }: { section: SectionEntry; past?: boolean }) {
  useEffect(() => {
    if (!past) keepSection(section);
  }, [section, past]);
  return (
    <Switched key={section.id} section={section.id}>
      <SectionPages section={section} />
    </Switched>
  );
}

function SectionPages({ section }: { section: SectionEntry }) {
  if (section.id === "home") return <HomePage />;
  if (section.id === "trips") return <TripsSection />;
  if (section.id === "loads") return <LoadsSection />;
  if (section.id === "billing") return <BillingSection />;
  if (section.id === "customers") return <CustomersSection />;
  if (section.id === "facilities") return <FacilitiesSection />;
  if (section.id === "documents") return <DocumentsSection />;
  if (section.id === "fleet") return <FleetSection />;
  if (section.id === "maintenance") return <MaintenanceSection />;
  if (section.id === "compliance") return <ComplianceSection />;
  if (section.id === "expenses") return <ExpensesSection />;
  if (section.id === "accounting") return <AccountingSection />;
  if (section.id === "fuel-tax") return <FuelTaxSection />;
  if (section.id === "driver-pay") return <PaySection />;
  if (section.id === "me") return <MeSection />;
  if (section.id === "map") return <MapPage />;
  return <SettingsSection />;
}

function Plain({ title, children }: { title: string; children: ReactNode }) {
  useTitle(title);
  return (
    <>
      <h1>{title}</h1>
      <p className="lead">{children}</p>
    </>
  );
}
const NothingYet = ({ past }: { past: SectionEntry[] }) => (
  <Plain title="Nothing to show yet">
    {past.length
      ? "Your company has turned off what you use. Past records: "
      : "Your account has no access yet. Ask your administrator, then sign in again."}
    {past.map(({ id, label }, i) => (
      <span key={id}>
        {i > 0 && ", "}
        <Link to={`/${id}`}>{label}</Link>
      </span>
    ))}
  </Plain>
);
const NotYours = () => <Plain title="No access">Ask your administrator for access.</Plain>;
export const NotFound = () => <Plain title="Page not found">Choose a section from the menu.</Plain>;

export function App(props: {
  install: Install;
  /** What to show until the server answers, from when it last did. */
  kept?: Parameters<typeof bringBack>[1];
  signInProblem?: string;
  signInNow?: boolean;
}) {
  const { kept = [], signInProblem, signInNow } = props;
  const worn = useSyncExternalStore(onPaint, wornTheme);
  const used = useSyncExternalStore(onChrome, usedChrome);
  const install = useMemo(
    () => ({
      ...props.install,
      theme: worn.theme,
      companyThemeProblem: worn.problem,
      chrome: used.chrome,
      chromeProblem: used.problem,
    }),
    [props.install, worn, used],
  );
  const [queries] = useState(() => {
    const made = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 30_000,
          networkMode: "always",
          // What the server turned down it would turn down again.
          retry: (tried, e) => !refused(e) && tried < 3,
        },
      },
      queryCache: new QueryCache({
        // Reading who is asking must not set itself off again.
        onError: (e, { queryKey }) => (queryKey[0] === "me" ? tell(e) : told(e)),
      }),
      mutationCache: new MutationCache({ onError: told }),
    });
    function told(e: Error) {
      tell(e);
      noteClosed(made, e);
      noteSwitched(made, e);
    }
    bringBack(made, kept);
    forgetOff(made, install.session.lastMe());
    return made;
  });
  const { session } = install;
  useDownloadsEnd(session);
  // What was read as one person must not be there for the next.
  useEffect(
    () =>
      session.onChange(() => {
        if (!session.signedIn()) queries.clear();
      }),
    [session, queries],
  );
  return (
    <InstallContext value={install}>
      <QueryClientProvider client={queries}>
        <BrowserRouter>
          <Pages signInProblem={signInProblem} signInNow={signInNow} />
        </BrowserRouter>
        <UpdateNotice />
      </QueryClientProvider>
    </InstallContext>
  );
}
