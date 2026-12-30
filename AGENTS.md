# Working on the OllieFMS app

A static React app. The design record, with the reasons, is
https://claude.ai/artifact/TiGDiYUuiPW76MW2fHVy9S (AP1 on).

## Layout

- `src/config.ts`: the install's settings, read from `/config.json` at start.
- `src/auth/session.ts`: sign-in, the tokens every tab shares, sign-out.
- `src/company.ts`, `src/pages/SignedOut.tsx`: the page before sign-in, in the company's name, logo and color. It looks
  like the server's sign-in page (`src/idp/assets.ts` there): change both. It asks the server without the SDK, whose
  client needs a sign-in.
- `src/sections.ts`: the menu, and what each section needs.
- `src/ui/Pages.tsx`, `src/ui/Table.tsx`: a full list. Read it with `usePages`, or `usePiece` where it is all here, and
  show it in a `Table` whose columns are named. A count or a sum beside it covers every page, never the open one. Older
  servers don't count, so the pager also works from cursors. `sorts` names the fields the server sorts by, and a column's
  `sort` is its field: leave out one the server refuses this person (docs/design/list-sorting.md there).
- `src/home/`: Home, where the app opens for the office: every section's needs-attention list on one page, what the trucks
  are doing, and the company's figures (`performance.get`, which decides by scope who sees which). A new kind of
  attention item needs its words in `KINDS` there. Somebody shown only their own records has no Home, and neither has
  somebody with a single section. Its CSS classes begin with `home-`.
- `src/theme/`: the theme format and its checks, the built-in theme, applying one.
- `src/extensions/`: widgets and screens made by others, in sealed frames. `extensions.ts` checks the install's list and
  `bridge.ts` answers what a frame asks. Never give a frame the token, `allow-same-origin` or a write. Its messages are
  version 1 and documented in `docs/extensions.md`: add to them, but don't change them.
- `src/chrome/`: a company's own bars and menu, drawn by a module in sealed frames (`docs/chrome.md`). `chrome.ts` checks
  its description, `bridge.ts` answers its frames, `page.ts` reads a page's title, tabs and buttons off the page and
  `Frame.tsx` falls back to the app's own when a frame stops answering. A module may press only what opens a page or a
  form: `a.button`, and a button `<Opens>` marks with `data-opens`. Never mark one that saves at once. `used.ts` holds
  the module in use: the server can name another at any time, so take it from `useInstall()`, never from the start.
- `src/trips/`: the Trips section. `model.ts` turns a trip into words and stretches of time.
  `StopStep.tsx` is a stop's row and what opens under it; `EditStop.tsx` changes the trip's side of a stop
  and the load's side of it apart, as two records. `Site.tsx` is what a driver needs to get into a stop. `Mine.tsx` is Trips for somebody with only their own.
- `src/map/`: the live map. `provider.ts` is what the app asks of a map; `maplibre.ts` answers it.
  `route.ts` turns the server's route, and where the truck was seen, into lines.
- `src/loads/`, `src/customers/`: what customers order and pay for. A trip shows no money, and a load says
  where its trip is only by asking the trip.
- `src/facilities/`: shippers, receivers and yards. `draft.ts` turns the form into a patch. What drivers read is kept
  apart from the office's notes. `src/tips/`: what drivers tell each other about a facility; who wrote or reported
  a tip shows only to the office, and is never kept in the browser.
- `src/billing/`: invoices, sending them, and payments. Sums are worked out in cents (`cents`), never in dollars. `remittance.ts` reads a pasted list of what a customer paid. `carrier.ts` and `Carrier*.tsx` are the statements a carrier sends a company leased to it: the server works out what each line is and what recording does.
- `src/tolls/`: tolls plaza by plaza, under Expenses. `file.ts` reads only a file's headings, so that somebody can say which column holds what; the server reads the file. Expenses are created only from the list that was shown (`Book.tsx`). A server without tolls answers 404 and the tab stays away (`useAccounts` gives null).
- `src/factoring/`: factors, the schedules of invoices sold to them, and their ledgers. The server checks each deposit to the cent; the app only shows what the terms come to.
- `src/fleet/`: trucks, trailers and drivers. `model.ts` lists each form's boxes by the server's field name;
  `changes` turns what was typed into a patch. Seats and hitches are replaced whole, so check them first.
- `src/trips/TripForm.tsx`: makes and edits a trip. A load's stop takes its place and time from the load. Stops
  already reached keep their place. The server calculates miles nobody
  entered; the boxes leave those empty, since sent back they could count as entered. `Miles.tsx` offers the
  road's miles only where the server asks for a look.
- `src/pay/`: drivers' statements, adjustments, regular deductions, escrow, rates and the pay schedule. A draft is
  worked out by the server at each read, so approving sends the four sums that were shown. How a
  trip is paid is shown here and never on the trip. `lacks` says what a trip's pay still needs.
  `usePayPlans` is null on a server from before pay plans and empty while a company pays by terminal: show terminal
  pay only then. A company switches once, for good, so its browser tests are in `e2e/pay-plans.alone.ts`.
- `src/expenses/`: what the company and its drivers spend, its review, and totals. `payChange` says what a review
  does to a driver's pay, before it is made. `lookalikes` points out an expense that may be entered twice.
  Days and times are on the fleet's clock (`useFleetClock`). A rejected expense goes back for review by a
  change to it or by `SendAgain`, with its receipt or a word to the reviewer. Reviewers are told the effect on pay even without `pay:read`,
  because it is what they decide.
- `src/fueltax/`: IFTA fuel tax returns, miles by truck and state, and trip sheets. The server works a return out
  at each read, and a filing keeps the figures it was sent. The app files nothing with a state: it records what was.
- `src/accounting/`: the books: bills and vendors, bank statements, reports, the journal and closing a month. The
  server posts and matches; the app never adds up a balance. Everything read is kept under `["accounting", …]`.
- `src/settings/`: the company, people and their access, terminals, truck tablets, the fleet's settings, email,
  the company's own sign-in server, the programs that may connect, the server's modules, and when support looked at
  the setup.
  `model.ts` has the words for scopes and fleet settings; one it doesn't know is shown in the server's own. It names
  roles, because an administrator gives them; it still decides nothing by them. `src/ui/Once.tsx` shows what the server
  tells once.
- `src/maintenance/`: jobs, defects, service plans, and the calendar. The server says what is due. The day a
  service counted in miles falls due is this app's guess, always drawn dashed and called estimated.
  `inspections.ts` and `Inspections.tsx` are drivers' inspection reports. Never call a report with nothing wrong a
  legal duty: federal rules ask for one only when a defect is found, and the company decides the rest.
- `src/compliance/`: permits, policies, filings, and the dates kept on drivers, trucks and trailers. `papersOf`
  makes one list of both kinds.
- `src/documents/`: every paper on file, what each is about and which drivers are shown it. The server takes a
  document's links and audience only whole, so a change goes by the list as read just before it (`relink`).
- `src/ui/Documents.tsx`: showing and adding scans. `src/ui/units.ts`: finding a truck, trailer or driver by name.
- `src/v2import/`: the owner's import from OllieFMS v2, under Settings. The server runs it in the background and
  nothing tells of it, so the pages ask again. `e2e/v2-trial.json` is a real answer to a trial run of the server's sample.
- `src/export/`: the owner's export, and all that shows while the company is closed (`ClosedPage`). Downloads run in one
  queue outside React, so they outlive the page. A 403 `company-closed` makes the app read `/v1/me` again (`noteClosed`).
- `src/files/`: looking at a file over the page, and saving it. Put `<FileButtons>` wherever a PDF or photo can be
  had. `pdf.ts` loads pdf.js on first use. Its fonts and decoders come from `vite.config.ts`, and it runs without
  WebAssembly, because the security headers allow none.
- `src/ui/Sheets.tsx`: opens a form over the page, which stays when the row it came from goes. It keeps what it
  was given, so a form that must see changes reads the record itself.
- `src/ui/boxes.tsx`: a sheet's boxes, and what was changed in them.
- `src/problem.ts`: what a person is told when a call fails. Reads and changes say it by themselves; anything caught by hand goes through `plain`.
- `src/save.ts`: every change goes through `useSave`, which keeps its idempotency key over a lost answer.
- `src/attention/`: what the server says needs somebody, in words, and the menu's counts.
- `src/notices/`: notifications: the list, each person's choices, and showing them while the app is closed. The
  server words them. `push.ts` keeps this browser's subscription right each time the app comes into view, `Banners.tsx` says when it can't and
  shows urgent ones in the open app, and `public/push.js` is the part of the
  service worker that shows and opens them. `pageOf` turns the server's paths into this app's; none is followed as it is.
- `src/me/`: a driver's own permit book, license and contact details, at the paths the server's reminders name.
- `src/kept.ts`: the copy of the trips in the browser's database, for opening with no connection. It holds no
  money, and of people only names, the numbers to call at a stop and a driver's own cab papers. Add a read to `KEPT` only if that stays so.
- `src/live.ts`: one events stream for every open tab, and what to read again after a change.
- `src/shell/`: the menu and the frame. `src/pages/`: the pages. `src/ui/`: shared pieces.
- `test/`: Vitest. `e2e/`: Playwright, against a real server. A test that changes the whole company for
  everybody goes in `*.alone.ts`, which runs after the others.

## Rules

- **Scopes decide, never roles.** Ask `can(me, "operation.id")`. Never
  read a role's name. Show an item only to someone who can act on it. The server
  still decides; the app only leaves out what would be refused.
- **Ask for features with it.** `can` from `src/features/model.ts` (or `useCan()`) is also false for what the company
  has switched off, so use it and not the SDK's own. `allowed` asks for the scopes alone, for a link to an old record.
  `isOn` is for a field or word that belongs to a feature. A new page of a feature goes in `PAGES` there.
- **A trip never shows money.** Trips are what a truck does, with or without a
  load. Loads are what a customer ordered, and hold the financials.
- **Every server call goes through `@olliefms/sdk`.** It is in `vendor/` until it
  is on npm. `npm run sdk:update` rebuilds it from its source; then set
  `e2e/server-version` to the commit in its `spec/server.json`.
- **A theme is data.** Nothing from one is run, or put in the page as markup or
  CSS text. Its colours are checked for contrast, so take colours only from the
  theme's variables, in pairs that `src/theme/theme.ts` checks. A new pair goes there.
- **A company's colors go over the theme** (`src/theme/company.ts`), as the server worked them out: derive no
  shade here. What is filled and has words on it takes `--button` and `--on-button`, a mark without words `--accent`:
  they differ for a yellow company.
- **A company's own theme** comes with `/v1/brand` (`wearTheme` in `src/theme/apply.ts`) and goes over the install's
  (`over`). `useInstall().theme` is what is on now, and it can change while the app is open. `src/settings/themeFile.ts`
  turns a theme folder into what the server takes.
- **The theme format is a promise** (`docs/legal/EXTENSION-INTERFACES.md`). Adding
  an optional entry is fine. Changing or removing one needs a new format version.
- **So is the widget interface**: the list of extensions and the messages of `src/extensions/bridge.ts`, as
  `docs/extensions.md` gives them. Add to version 1, and change or remove nothing in it.
- **And the chrome interface**: a module's description and the messages of `src/chrome/bridge.ts`, as `docs/chrome.md`
  gives them, on the same terms. A page keeps its title, tabs and buttons in `header.top`, where a module's bar finds
  them. The foot line with About and "Use the standard layout" stays the app's own.
- **The About screen stays** reachable by everyone, signed in or not, with its
  copyright, licence, warranty and source lines. The licence exception depends on it.
- **A stop's times are shown on the stop's own clock**, naming the zone where it isn't
  the reader's. What the hours planner worked out is drawn dashed and called estimated.
- **Drivers and trucks are never on the map alone.** The list beside it says the same.
- **No inline scripts or styles**, and no other hosts: the Content-Security-Policy
  in the `Caddyfile` refuses them. A new host is a setting, documented.
- **Times are on the reader's clock**: `here` in `src/time.ts`, which is the zone they chose or the device's. Never
  use the browser's own local time functions.
- **Nothing read as one person stays for the next.** Whatever is kept in the
  browser is removed at sign-out: add new keys to `clear()` in `session.ts`. What the server
  tells anyone (`olliefms.company`) stays.
- **Pages come from the host first**, and from the browser's copy only when the host
  can't answer, so new versions, settings and headers reach everyone on a reload.
- **Function over form:** this is a back-office app. On a computer a record takes one line of a list where it
  fits, its buttons on that line; filters and form fields sit side by side. Sizes under `pointer: fine` are for
  a mouse; phones keep finger-sized controls.
  Put an action's words in `<Glyph>` (`src/ui/Glyph.tsx`): with a mouse it is an icon with a tooltip, on a
  touchscreen and in forms the words, whoever is signed in. No two actions side by side may share an icon.
- **Words are short and standard.** A label is the trade's usual term in a word or three ("Driver", "Reason",
  "Unapplied payments"). Don't explain what a screen, field or button already shows. A sentence under one earns its
  place only by saying what can't be seen: a consequence, a default, or why something is refused.
- **Somebody who sees only their own records gets a page made for one person,** not a dispatcher's page with one
  row in it: see `src/trips/Mine.tsx`. `reach(me, operation)` says which they are.
- **WCAG 2.2 AA:** works by keyboard, never says something by colour alone.
- Licence texts and the designation file change only with the owner's approval.
