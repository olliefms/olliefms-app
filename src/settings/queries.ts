import { discoverServer, OllieApiError, type Result } from "@olliefms/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useSaveAbout } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan } from "../trips/queries.js";
import { usePages } from "../ui/Pages.js";
import type { Account, Device, Principal, Program } from "./model.js";

/** Every scope the server knows of, which can be more than an older sign-in could ask for. */
export function useOffered(enabled: boolean) {
  const { config } = useInstall();
  return useQuery({
    queryKey: ["settings", "offered"],
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => (await discoverServer(config.server)).scopes ?? [],
  }).data;
}

/** With an outside identity provider the server keeps no accounts, and has no such page. */
const none = (e: unknown): null => {
  if (e instanceof OllieApiError && e.status === 404) return null;
  throw e;
};

/** Everybody with an account, by name; null where an outside identity provider keeps them. */
export function useAccounts() {
  const { client } = useInstall().session;
  const allowed = useCan()("idp.users.list");
  return useQuery({
    queryKey: ["settings", "accounts"],
    enabled: allowed,
    queryFn: async ({ signal }) => {
      const accounts: Account[] = [];
      try {
        for await (const account of client.idp.users.listAll({ limit: 200 }, { signal }))
          accounts.push(account);
      } catch (e) {
        return none(e);
      }
      return accounts.sort((a, b) => a.displayName.localeCompare(b.displayName));
    },
  });
}

/** One account, or null where there is none by that id. */
export function useAccount(id: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["settings", "account", id],
    refetchOnMount: "always",
    queryFn: () => client.idp.users.get(id).catch(none),
  });
}

/** Puts an account as a change left it on its page at once: a form opened before the page has read it again goes by it. */
export function useAccountNow() {
  const queries = useQueryClient();
  return (account: Account) => queries.setQueryData(["settings", "account", account.id], account);
}

/** Everybody the server has met, whoever keeps their accounts. When it last did is null where it wasn't kept. */
export function usePeople() {
  const { client } = useInstall().session;
  const allowed = useCan()("principals.list");
  return useQuery({
    queryKey: ["settings", "people"],
    enabled: allowed,
    queryFn: async ({ signal }) => {
      const people: Principal[] = [];
      for await (const person of client.principals.listAll({ kind: "user", limit: 200 }, { signal }))
        people.push(person);
      return people.sort((a, b) => a.displayName.localeCompare(b.displayName));
    },
  });
}

export function usePasskeys(id: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["settings", "passkeys", id],
    queryFn: async () => (await client.users.listCredentials(id)).items,
  });
}

export const LAYOUT = ["settings", "chrome"];
/** The company's chrome module, and whether it is on. Null on a server from before there were such modules. */
export function useCompanyChrome() {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: LAYOUT,
    enabled: useCan()("settings.chrome.update"),
    queryFn: async () => (await client.settings.chrome.get().catch(none))?.chrome ?? null,
  });
}

export function useDevices() {
  const { client } = useInstall().session;
  const allowed = useCan()("devices.list");
  return useQuery({
    queryKey: ["settings", "devices"],
    enabled: allowed,
    // How a tablet is doing is not in the journal, so nothing says that it changed.
    refetchInterval: MINUTE,
    queryFn: async ({ signal }) => {
      const devices: Device[] = [];
      for await (const device of client.devices.listAll({ limit: 200 }, { signal })) devices.push(device);
      return devices;
    },
  });
}

/** What the company lets its truck tablets do, and the trucks with choices of their own. */
export function useTabletSettings() {
  const { client } = useInstall().session;
  const allowed = useCan()("settings.truckTablets.get");
  return useQuery({
    queryKey: ["settings", "tablet-features"],
    enabled: allowed,
    refetchOnMount: "always",
    queryFn: () => client.settings.truckTablets.get(),
  });
}

export const COMPANY = ["settings", "company"];
export function useCompany() {
  const { client } = useInstall().session;
  const allowed = useCan()("brand.get");
  return useQuery({
    queryKey: COMPANY,
    enabled: allowed,
    queryFn: () => client.brand.get(),
  });
}

/** The company's own theme, and whether the server takes any. Null on a server from before them. */
export const THEME = ["settings", "theme"];
export function useCompanyTheme() {
  const { client } = useInstall().session;
  const allowed = useCan()("brand.theme");
  return useQuery({
    queryKey: THEME,
    enabled: allowed,
    queryFn: () => client.brand.theme().catch(none),
  });
}

export function useRules(fresh = false) {
  const { client } = useInstall().session;
  const allowed = useCan()("settings.fleet.get");
  return useQuery({
    queryKey: ["settings", "rules"],
    enabled: allowed,
    refetchOnMount: fresh ? "always" : true,
    queryFn: async () => (await client.settings.fleet.get()).settings,
  });
}

export function useEmail(fresh = false) {
  const { client } = useInstall().session;
  const allowed = useCan()("email.settings");
  return useQuery({
    queryKey: ["settings", "email"],
    enabled: allowed,
    refetchOnMount: fresh ? "always" : true,
    queryFn: () => client.email.settings(),
  });
}

/** The company's own sign-in server, or null where an outside identity provider keeps the accounts, or an older server has none. */
export function useCompanySignIn() {
  const { client } = useInstall().session;
  const allowed = useCan()("idp.companySignIn.get");
  return useQuery({
    queryKey: ["settings", "sign-on"],
    enabled: allowed,
    refetchOnMount: "always",
    queryFn: () => client.idp.companySignIn.get().catch(none),
  });
}

export type MessageStatus = "queued" | "sent" | "failed" | "suppressed" | "cancelled";
export function useMessages(status: MessageStatus | "") {
  const { client } = useInstall().session;
  const allowed = useCan()("email.messages");
  return usePages({
    queryKey: ["settings", "messages", status],
    size: 25,
    local: true,
    enabled: allowed,
    read: (paging, options) => client.email.messages({ ...(status ? { status } : {}), ...paging }, options),
    // One that is on its way is watched until it is there.
    refetchInterval: (rows) => (rows.some((message) => message.status === "queued") ? 5_000 : false),
  });
}

export function useRefusals() {
  const { client } = useInstall().session;
  return usePages({
    queryKey: ["settings", "refusals"],
    size: 25,
    local: true,
    read: (paging, options) => client.email.suppressions(paging, options),
  });
}

/** The programs that may connect, or null where an outside identity provider keeps them. */
export function usePrograms() {
  const { client } = useInstall().session;
  const allowed = useCan()("idp.clients.list");
  return useQuery({
    queryKey: ["settings", "programs"],
    enabled: allowed,
    queryFn: async ({ signal }) => {
      const programs: Program[] = [];
      try {
        for await (const program of client.idp.clients.listAll({ limit: 200 }, { signal }))
          programs.push(program);
      } catch (e) {
        return none(e);
      }
      return programs.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
    },
  });
}

export function useProgram(id: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["settings", "program", id],
    refetchOnMount: "always",
    queryFn: () => client.idp.clients.get(id).catch(none),
  });
}

/** Every scope the server knows now, as it spells them. */
export function useCatalog() {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["settings", "catalog"],
    queryFn: async () => (await client.system.version()).scopes.map(({ name }) => name),
  });
}

export function useAllWebhooks() {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["settings", "webhooks"],
    queryFn: async ({ signal }) => {
      const hooks: Result<"webhooks.adminList">["items"] = [];
      for await (const hook of client.webhooks.adminListAll({ limit: 200 }, { signal })) hooks.push(hook);
      return hooks;
    },
  });
}

export function useModules() {
  const { client } = useInstall().session;
  const allowed = useCan()("modules.list");
  return useQuery({
    queryKey: ["settings", "modules"],
    enabled: allowed,
    queryFn: async () => (await client.modules.list()).items,
  });
}

/** When support looked at how the company is set up, the newest first. None on a server from before it kept that. */
export function useSupportLooks() {
  const { client } = useInstall().session;
  const allowed = useCan()("settings.supportAccess.list");
  return useQuery({
    queryKey: ["settings", "support-access"],
    enabled: allowed,
    queryFn: async () => (await client.settings.supportAccess.list().catch(none))?.items ?? [],
  });
}

export function useModule(name: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["settings", "module", name],
    refetchOnMount: "always",
    queryFn: () => client.modules.get(name).catch(none),
  });
}

export function useModuleSettings(name: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["settings", "module", name, "settings"],
    refetchOnMount: "always",
    queryFn: () => client.modules.settings.get(name),
  });
}

/** What says something else once a setting, an account, a tablet or a terminal changed. */
export const READS = ["settings", "terminals", "find"];
export const useSettingsSave = <T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) =>
  useSaveAbout(READS, change);
