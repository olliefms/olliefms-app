// The page's title, tabs and buttons, a search over everything, notifications, the company's apps and the
// account, all on one line. Whatever people typed goes in with textContent, never as HTML.
const { olliefms } = globalThis;
const at = (id) => document.getElementById(id);
const bar = at("bar");
const words = at("words");
const results = at("results");
const none = at("none");
const PANELS = { apps: at("app-list"), me: at("account") };
let context;

function make(tag, given = {}, ...children) {
  const { data = {}, aria = {}, ...rest } = given;
  const element = Object.assign(document.createElement(tag), rest);
  Object.assign(element.dataset, data);
  for (const [name, value] of Object.entries(aria)) element.setAttribute(`aria-${name}`, value);
  element.append(...children.filter((child) => child !== undefined && child !== ""));
  return element;
}
function icon(outline) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", outline);
  svg.append(path);
  return svg;
}

// What drops down. One at a time, and the frame reaches over the page only meanwhile.

let dropped;
function drop(panel, from) {
  if (dropped && dropped.panel !== panel) hide();
  dropped = { panel, from };
  panel.hidden = false;
  from?.setAttribute("aria-expanded", String(panel !== none));
  const box = (from === words ? at("search") : from)?.getBoundingClientRect();
  const wide = panel === results || panel === none;
  panel.style.width = wide && box && !context.phone ? `${box.width}px` : "";
  panel.style.left = wide && box && !context.phone ? `${box.left}px` : "";
  olliefms.grow(true);
}
function hide() {
  if (!dropped) return;
  dropped.panel.hidden = true;
  none.textContent = "";
  dropped.from?.setAttribute("aria-expanded", "false");
  dropped = undefined;
  words.removeAttribute("aria-activedescendant");
}
function close() {
  hide();
  bar.classList.remove("searching");
  olliefms.grow(false);
}
olliefms.onShrunk(() => {
  hide();
  bar.classList.remove("searching");
});
document.addEventListener("click", (e) => {
  if (dropped && (e.target === document.documentElement || e.target === document.body || e.target === bar))
    close();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || (!dropped && !bar.classList.contains("searching"))) return;
  const { from } = dropped ?? {};
  const searching = bar.classList.contains("searching");
  close();
  (searching ? at("find") : from)?.focus();
});
for (const id of ["apps", "me"])
  at(id).addEventListener("click", () => (dropped?.from === at(id) ? close() : drop(PANELS[id], at(id))));

// Search

let picked = -1;
const options = () => [...results.querySelectorAll("[role=option]")];
function pick(next) {
  const all = options();
  picked = all.length ? (next + all.length) % all.length : -1;
  all.forEach((option, i) => {
    option.setAttribute("aria-selected", String(i === picked));
  });
  const chosen = all[picked];
  chosen?.scrollIntoView({ block: "nearest" });
  if (chosen) words.setAttribute("aria-activedescendant", chosen.id);
  else words.removeAttribute("aria-activedescendant");
}
function go(option) {
  words.value = "";
  close();
  olliefms.open(option.dataset.path);
}
function show({ groups, partial }) {
  let count = 0;
  results.replaceChildren(
    ...groups.map(({ name, icon: outline, items }) =>
      Object.assign(
        make(
          "div",
          { aria: { label: name } },
          make("p", { textContent: name, aria: { hidden: "true" } }),
          ...items.map(({ title, detail, path }) => {
            count += 1;
            const option = make(
              "div",
              { id: `found-${count}`, data: { path }, aria: { selected: "false" } },
              icon(outline),
              make("strong", { textContent: title }),
              make("span", { textContent: detail }),
            );
            option.role = "option";
            option.addEventListener("click", () => go(option));
            return option;
          }),
        ),
        { role: "group" },
      ),
    ),
  );
  if (count) {
    drop(results, words);
    pick(0);
  } else say(partial ? "Some lists couldn't be searched. Try again." : "Nothing found.");
}
function say(text) {
  results.replaceChildren();
  drop(none, words);
  // After it is shown, so that a screen reader says it.
  setTimeout(() => {
    none.textContent = text;
  }, 50);
}
words.addEventListener("input", async () => {
  const asked = words.value.trim();
  // Typing again after Escape begins a search anew, and one letter would find nearly everything.
  if (asked.length < 2) {
    olliefms.search("").catch(() => {});
    if (dropped?.from === words) {
      hide();
      if (!bar.classList.contains("searching")) olliefms.grow(false);
    }
    return;
  }
  try {
    const found = await olliefms.search(asked);
    if (words.value.trim() === asked && document.hasFocus()) show(found);
  } catch (e) {
    if (e.code !== "replaced") say("Search didn't work. Try again.");
  }
});
words.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") pick(picked + 1);
  else if (e.key === "ArrowUp") pick(picked - 1);
  else if (e.key === "Enter" && dropped?.panel === results && options()[picked]) go(options()[picked]);
  else return;
  e.preventDefault();
});
// The keyboard stays in the box while the mouse picks.
results.addEventListener("mousedown", (e) => e.preventDefault());
function search() {
  // Where the box doesn't fit, it takes the whole bar while it is used.
  if (at("search").offsetParent === null) bar.classList.add("searching");
  words.focus();
  words.select();
}
olliefms.onSlash(search);
at("find").addEventListener("click", search);
at("cancel").addEventListener("click", () => {
  words.value = "";
  close();
  at("find").focus();
});

// The rest of the bar

at("bell").addEventListener("click", () => olliefms.open("/notifications"));
at("open-account").addEventListener("click", () => {
  close();
  olliefms.open("/account");
});
at("sign-out").addEventListener("click", () => olliefms.signOut());

/** Replaces what is in a part of the bar only if it changed, so that the keyboard stays on what it is on. */
const drawn = new Map();
function draw(part, given, children) {
  const now = JSON.stringify(given);
  if (drawn.get(part) === now) return;
  drawn.set(part, now);
  const on = [...part.children].indexOf(document.activeElement);
  part.replaceChildren(...children());
  if (on >= 0) part.children[on]?.focus();
}

olliefms.onContext((next) => {
  context = next;
  const { page, person, menu, settings, phone } = next;
  // A phone has room for one step back. Names that are cut short are whole in their tooltip.
  const back = page.path.at(-1);
  draw(at("title"), [phone, page.path, page.title], () => [
    ...(phone
      ? back
        ? [
            make(
              "button",
              {
                type: "button",
                className: "back",
                aria: { label: `Back to ${back.label}` },
                onclick: () => olliefms.open(back.path),
              },
              icon("M15 5l-7 7 7 7"),
            ),
          ]
        : []
      : page.path.flatMap(({ label, path }) => [
          make("button", {
            type: "button",
            textContent: label,
            title: label,
            onclick: () => olliefms.open(path),
          }),
          make("span", { textContent: "›", aria: { hidden: "true" } }),
        ])),
    make("strong", { textContent: page.title, title: page.title, aria: { current: "page" } }),
  ]);
  draw(at("tabs"), [phone, page.tabs], () =>
    phone
      ? []
      : page.tabs.map(({ id, label, current }) =>
          make("button", {
            type: "button",
            textContent: label,
            onclick: () => olliefms.tab(id),
            ...(current ? { aria: { current: "page" } } : {}),
          }),
        ),
  );
  draw(at("buttons"), [phone, page.buttons], () =>
    phone
      ? []
      : page.buttons.map(({ id, label, icon: outline, disabled, main }) =>
          make(
            "button",
            {
              type: "button",
              disabled,
              className: main ? "main" : "",
              onclick: () => olliefms.press(id),
              ...(outline ? { title: label, aria: { label } } : {}),
            },
            outline ? icon(outline) : label,
          ),
        ),
  );
  words.placeholder = "Search trips, loads, customers…";

  at("bell").hidden = person.unread === null;
  at("bell").setAttribute("aria-label", `Notifications${person.unread ? `, ${person.unread} unread` : ""}`);
  const badge = at("bell").querySelector("b");
  badge.hidden = !person.unread;
  badge.textContent = person.unread > 99 ? "99+" : person.unread;

  // The person's own list, from the company's sign-in server, or else the one in chrome.json. There, an app that
  // goes with a section is only for those who have that section. It lets nobody in: each app has its own sign-in.
  // Until the app knows which it is, there is none to show.
  const paths = menu.flatMap(({ links }) => links.map(({ path }) => path));
  const apps = (next.apps === null ? (settings.apps ?? []) : (next.apps ?? [])).filter(
    ({ section }) => !section || paths.includes(`/${section}`),
  );
  at("apps").hidden = !apps.length;
  at("app-list").style.setProperty("--columns", Math.min(apps.length, 3));
  draw(at("app-list"), apps, () =>
    apps.map(({ name, url, icon: file }) =>
      make(
        "button",
        {
          type: "button",
          onclick: () => {
            olliefms.link(url);
            close();
          },
        },
        file
          ? make("img", { src: file, alt: "" })
          : make("i", { textContent: name.slice(0, 1), aria: { hidden: "true" } }),
        make("span", { textContent: name }),
      ),
    ),
  );

  const parts = person.name.split(/\s+/).filter(Boolean);
  at("me").textContent = [parts[0], parts.length > 1 ? parts.at(-1) : ""]
    .map((part) => [...(part ?? "")][0] ?? "")
    .join("")
    .toUpperCase();
  at("me").setAttribute("aria-label", `Account, ${person.name}`);
  at("name").textContent = person.name;
  makeRoom();
});

/** On a narrow screen the search box makes way for a button, so that the tabs and the page's name keep their room. */
function makeRoom() {
  if (dropped || bar.classList.contains("searching")) return;
  bar.classList.toggle("tight", !!context?.phone);
  const name = at("title").querySelector("strong");
  const cut = name && name.scrollWidth > name.clientWidth && name.clientWidth < 160;
  if (cut || bar.scrollWidth > bar.clientWidth) bar.classList.add("tight");
}
new ResizeObserver(makeRoom).observe(document.documentElement);
document.fonts.addEventListener("loadingdone", makeRoom);
