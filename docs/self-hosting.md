# Hosting the app yourself

The app is a set of static files. It holds no data and has no secrets: it runs
in each person's browser and talks to your OllieFMS server.

You need a running [olliefms-server](https://github.com/olliefms/olliefms-server),
no older than the commit in [`e2e/server-version`](../e2e/server-version),
and an https address for the app, such as `https://fleet.example.com`. Browsers
only allow installing the app, and opening it offline, over https. The app needs
an address of its own: it can't live in a folder such as `example.com/fleet/`.

## 1. Let the server know about the app

On the server, register the app and let its address call the API.

```sh
olliefms idp client add --name "OllieFMS" --public --first-party \
  --redirect-uri https://fleet.example.com/callback \
  --post-logout-redirect-uri https://fleet.example.com/
```

With the server's own compose file the command is inside the container. Run this in the server's folder instead:

```sh
docker compose exec server olliefms idp client add --name "OllieFMS" --public --first-party \
  --redirect-uri https://fleet.example.com/callback \
  --post-logout-redirect-uri https://fleet.example.com/
```

It prints a client id. Keep it: the app needs it as `OLLIEFMS_CLIENT_ID` in step 2, and nobody can sign in
without it. To choose the id yourself, use the server's `IDP_CLIENTS_FILE` instead; the app expects
`olliefms-app` when you set nothing.

If the app and the server have different addresses, add the app's to the
server's `CORS_ORIGINS`:

```sh
CORS_ORIGINS=https://fleet.example.com
```

The server reads its settings when it starts. With the compose file, run `docker compose up -d` after changing
`.env`; a plain restart keeps the old ones.

If your server uses an outside identity provider, register the app there as a
public client that uses the authorization code flow with PKCE and refresh
tokens, with the same two addresses, and set `OLLIEFMS_IDENTITY_PROVIDER` below.

## 2. Run the app

```sh
git clone https://github.com/olliefms/olliefms-app.git && cd olliefms-app
docker build -t olliefms-app \
  --build-arg APP_SOURCE_URL="https://github.com/olliefms/olliefms-app/tree/$(git rev-parse HEAD)" .
docker run -d -p 8080:8080 \
  -e OLLIEFMS_SERVER=https://api.example.com \
  -e OLLIEFMS_CLIENT_ID=<the client id from step 1> olliefms-app
```

Put your reverse proxy, which holds the https certificate, in front of port 8080. The server's guide
[Https](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/https.md) shows how to serve the app and
the server together through the proxy that comes with the server.

On a Mac without Docker, Apple's [`container`](https://github.com/apple/container) builds and runs the same
image: write `container` for `docker` in both commands.

| Setting                      | Default                         | What it does                                                                                                                                                      |
| ---------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OLLIEFMS_SERVER`            | the app's own address           | The server's address, with `https://` and nothing after the host name                                                                                             |
| `OLLIEFMS_CLIENT_ID`         | `olliefms-app`                  | The client id from step 1                                                                                                                                         |
| `OLLIEFMS_IDENTITY_PROVIDER` | none                            | Only for an outside identity provider: its address, such as `https://login.example.com`. If its token address is on another host, give both, separated by a space |
| `OLLIEFMS_THEME`             | the built-in theme              | The path of a theme, such as `/themes/acme/theme.json`: see [themes](themes.md)                                                                                   |
| `OLLIEFMS_SCOPE`             | every scope the server has      | The scopes to ask for at sign-in, separated by spaces. Keep `openid offline_access` in it                                                                         |
| `OLLIEFMS_MAP_STYLE`         | OpenFreeMap's Positron          | The address of a [MapLibre style](https://maplibre.org/maplibre-style-spec/), such as `https://maps.example.com/style.json`                                       |
| `OLLIEFMS_MAP_STYLE_DARK`    | OpenFreeMap's Dark              | The style for dark mode. With only `OLLIEFMS_MAP_STYLE` set, that one is used for both                                                                            |
| `OLLIEFMS_MAP_STYLE_AERIAL`  | US Geological Survey photos     | The style for the aerial view, or `none` for no aerial view. With `OLLIEFMS_MAP_STYLE` set there is none unless you name one                                      |
| `OLLIEFMS_MAP_HOSTS`         | The hosts of the map and photos | Every host the map reads from, separated by spaces: see [the map](#the-map)                                                                                       |
| `OLLIEFMS_EXTENSIONS`        | none                            | The path of a list of extra widgets and screens, such as `/extensions/list.json`: see [widgets and screens](extensions.md)                                        |
| `OLLIEFMS_DRIVER_APP`        | none                            | The [driver app](https://github.com/olliefms/olliefms-driver)'s address: see [the driver app](#the-driver-app)                                                    |
| `OLLIEFMS_EXTENSION_HOSTS`   | none                            | Every other host that those are on, separated by spaces, such as `https://widgets.example.com`                                                                    |
| `OLLIEFMS_CHROME`            | none                            | The description of a module that draws the bars or menu, such as `/extensions/acme/chrome.json`. A company's own comes first: see [chrome modules](chrome.md)     |
| `PORT`                       | `8080`                          | The port inside the container                                                                                                                                     |

`APP_SOURCE_URL` is a build setting. The About screen links to it as the source
code of the version you run. **If you change the app's code, the AGPL requires
you to offer your users your changed source**, so point it at that. Settings and
themes are not changes to the code.

### Without Docker

Run `npm ci && npm run build` with Node 22 or newer and serve `dist/`. Replace
`dist/config.json` with your settings:

```json
{
  "server": "https://api.example.com",
  "clientId": "<the client id from step 1>",
  "theme": "/themes/acme/theme.json"
}
```

The About screen names any setting it doesn't know, such as a mistyped one. Your web
server must also do what the [Caddyfile](../Caddyfile) does:

- Answer any path that isn't a file with `index.html`, except under `/assets/`,
  `/themes/`, `/extensions/` and `/licenses/`, where a missing file is a 404.
- Send `Cache-Control: no-cache` for everything outside `/assets/`, so that new
  versions and settings are seen.
- Send everything under `/extensions/` with the Caddyfile's own policy for it, if you use
  [widgets or screens](extensions.md) or a [chrome module](chrome.md). Its `sandbox` is what keeps their code from the app's storage. Refuse any
  path with a backslash (`%5c`), and never serve those files by another path without it.
- Send the same `Content-Security-Policy` headers, with your server's address in
  `connect-src`, `img-src` and `font-src`, and the map's hosts in `connect-src`. Name the hosts of widgets in `frame-src`. Sign-ins are kept in the
  browser's storage, and this policy is what stops foreign code from reading them.

### The driver app

If your drivers use the [driver app](https://github.com/olliefms/olliefms-driver), set `OLLIEFMS_DRIVER_APP`
(`driverApp` in `config.json`) to its address, such as `https://driver.example.com`. The page before sign-in then
offers **Office app** and **Driver app**, so people need to know only one address. The browser puts the one they
chose last first. It never goes to the driver app by itself, and the choice isn't shown once the office app is
installed. Leave `/sign-in` off the address, so that a driver can put the app on the phone before signing in.

When one office app serves [several tenants](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/tenancy.md),
write `{tenant}` for the first part of the address the page was opened at. With
`https://{tenant}.driver.example.com`, the page at `acme.example.com` leads to `acme.driver.example.com`. Your
reverse proxy has to pass on the `Host` header as the browser sent it, and a cache in between must keep each host's
answers apart. `{tenant}` has to be the whole first part of the host name, not `https://driver-{tenant}.example.com`,
and any address of three parts or more counts as a company's, so send only your companies' addresses to the app. At
an IP address or a short name such as `localhost` there is no choice. Without the Caddyfile, your
web server has to fill in `{tenant}` itself. A wrong address only leaves the choice out, and the About screen says
what is wrong with it.

In the driver app, `OLLIEFMS_OFFICE_APP` is the link back, from its commit `f7ec71a` on.

### On the server's own address

One address can serve both. Send `/v1`, `/idp`, `/track`, `/brand`,
`/.well-known`, `/openapi.json` and `/llms.txt` to the server and the rest to
the app, and leave `OLLIEFMS_SERVER` unset. `CORS_ORIGINS` isn't needed then.

## 3. Check it

Open the app's address and sign in. If the app shows "The app isn't set up yet",
the message says which setting is wrong. The About screen shows the server the
app uses, its version, and why a theme was refused.

| What you see                                                              | Likely cause                                                                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| "The sign-in page could not be opened"                                    | The server isn't reachable from the browser, or the app's address isn't in `CORS_ORIGINS`               |
| The server says the redirect address isn't valid                          | The client's redirect address isn't exactly the app's address followed by `/callback`                   |
| "This server doesn't know the app that sent you here."                    | `OLLIEFMS_CLIENT_ID` is missing, or isn't the id from step 1                                            |
| "There is no company at this address."                                    | The server is for many companies and none has this address: `/v1/brand` answered 404 with nothing in it |
| "The sign-in page could not be opened", with an outside identity provider | `OLLIEFMS_IDENTITY_PROVIDER` is missing one of its addresses                                            |
| "The map's background can't be read right now"                            | The style's address is wrong, or its host isn't in `OLLIEFMS_MAP_HOSTS`                                 |
| "Not turned on for your server", under Notifications                      | `VAPID_SUBJECT` isn't set on the server                                                                 |
| "The server can't be reached" after signing in                            | As the first row, or `OLLIEFMS_SERVER` has something after the host name                                |
| "The sign-in page could not be opened", after changing `OLLIEFMS_SERVER`  | The page was open since before the change: reload it. See below                                         |
| A chrome module's layout is unusable                                      | Open the app's address with `?layout=standard` after it: that browser then shows the standard layout    |

A changed `OLLIEFMS_SERVER` reaches each person when they next load a page. The exception is a browser that last
opened a version of the app without [this fix](https://github.com/olliefms/olliefms-app/pull/14), which kept the
first page with the old address in its security policy. Update the app, and have that person open it, wait a few
seconds and reload.

## The map

The map's background is [OpenStreetMap](https://www.openstreetmap.org/copyright)
data drawn by [OpenFreeMap](https://openfreemap.org), which needs no account or
key and promises no uptime. Each person's browser reads it from there directly,
so OpenFreeMap sees that person's network address and which area they look at. It
is not sent the names or positions of your trucks.

The way each trip and load goes comes from your olliefms-server. It follows real
truck roads once the server has a routing service: see
[Truck routes](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/routing.md)
in its guide. Without one the map draws dashed straight lines. The app needs no
setting for it, and shows the credit the routing service asks for.

To use another service, or tiles you host, set `OLLIEFMS_MAP_STYLE` and
list in `OLLIEFMS_MAP_HOSTS` every host the style names: for tiles, fonts and
icons as well as the style itself. A host left out is refused by the browser.
If the service needs a key in its address, everyone who uses the app can see that key, so
limit it to the app's address. In `config.json` the settings are
`mapStyle` and `mapStyleDark`. Keep the credit the service asks for: the app
shows the one named in the style, in the corner of the map. For OpenFreeMap that is OpenMapTiles
and OpenStreetMap, whose licences ask for it. OpenFreeMap's own name is optional, and is left out.

When the background can't be read, trucks and routes still show on a plain one.

### Aerial photos

The live map and each facility's map have a button for photos from the air, to find a gate or a
yard. They come from the US Geological Survey's
[National Map](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map),
which is in the public domain and needs no account or key. The photos cover the United States and
can be some years old. Nothing is read until somebody turns the photos on, and that browser then
keeps them on. It reads them from `basemap.nationalmap.gov` and `imagery.nationalmap.gov` directly,
so the Survey sees that person's network address and which area they look at. Road and town names
over the photos come from OpenFreeMap. The Survey makes the closest photos when they are first asked
for, which takes several seconds and sometimes longer. The map says "Loading photos…" until they come, or
"Some photos didn't load." when the Survey fails to send some. It asks for those again twice, after 10
and 30 seconds.

- To use another service, set `OLLIEFMS_MAP_STYLE_AERIAL` (`mapStyleAerial` in `config.json`) to its
  MapLibre style, and add its hosts to `OLLIEFMS_MAP_HOSTS`. Give each photo source its
  `maxzoom` and `tileSize` in the style itself, so that the map stops where the photos are sharpest.
- To keep these photos beside a street map of your own, set it to `/aerial.json`, and list the two
  hosts above and `https://tiles.openfreemap.org` with your own.
- To leave the button out, set it to `none`.

If you set `OLLIEFMS_MAP_HOSTS` already, or serve the app with a web server of your own, add the two
hosts to `connect-src` when you update. Without them the app says "Aerial photos unavailable here."

## What each person sees

The menu shows the sections a person's access allows, and you give access in
the app, under Settings, Users, or on the server, through [roles and scopes](https://github.com/olliefms/olliefms-server/blob/main/docs/scopes.md).
With an outside identity provider you give it there, and the app can only keep somebody out. Access you take away is
gone within minutes. Access you add reaches the app when the person signs in again.

A driver sees their own trips, with each stop's address and what you wrote for drivers under the facility, and a map
of their own truck while their trip is under way. The map needs the `positions:read:self` scope, which the server's
driver role has. With an outside identity provider, add it to your drivers there, or leave it out to give them no map.

When a dispatched trip changes, its driver sees the old beside the new at the top of Trips and confirms with "Got it".
The trip's page shows the office who hasn't confirmed, and after ten minutes so does the list Trips opens on. Somebody
who may change trips can mark a driver they told by phone. There is nothing to switch on. It needs server commit
`534393b` or later.

A trip and a load each have a History: who changed what, when, and through which program if it wasn't this app, with
the expenses, invoices and papers filed under them. It shows to people who hold `events:read`, never to a driver by
that role alone, and leaves out values they can't see on the record itself. Names and changes come from server commit
`299cba3` or later. With an outside identity provider the server knows no program's name, so it says "another program".

The numbers beside the sections, and the list Trips opens on, are what the server
finds that person could put right. When a silent truck, a long stop or an uncovered
trip starts to count is set under Settings, Fleet rules: see the server's guide,
[What needs attention](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/attention.md).

## What an administrator sets in the app

Settings lists its pages down the side, and shows each person the ones they may change. Somebody with `system:admin` (the owner role) sets the company's name, logo and address for
replies, its own mail server, and the fleet's settings: arrival times, warnings, hours of service, maintenance
and how long tracking links work. Each fleet setting follows the server's environment until the company chooses
its own value, and an empty box goes back to the server's. Fleet managers add people, terminals and truck
tablets. Nobody can give access they don't have themselves.

Fleets are optional groups of drivers, trucks and trailers, apart from the terminal, which is a place. Whoever
manages terminals adds them under Settings, Fleets, and **Add members** moves up to 200 of each kind at once. A
fleet with members can't be archived. Lists of drivers, trucks, trailers and trips can be narrowed to one fleet; a
trip counts by the fleet its truck or either driver is in now. The company's own time zone is on the Terminals page: it
decides which day work near midnight falls on, so change it between quarters. Without one, the main terminal's
counts. Both need server `bacd390` or later; see the server's guide,
[Fleets](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/fleets.md).

Under Single sign-on the same person links the company's own sign-in server (Authentik, Google Workspace, Microsoft
Entra, Okta or another OpenID Connect provider) and can require it. The page shows the redirect address to register
there. It needs server `680918e` or later; see the server's guide,
[A company's own sign-in server](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/company-sign-in.md).
Additional scope, on the same page, is one more scope to request at sign-in; most companies leave it empty. OllieFMS
reads one thing from it: a list of the person's apps, in a claim named `apps`, which a [chrome module](chrome.md) can
show as an app menu. Allow the scope for OllieFMS at the sign-in server first. The field needs server `2997011` or later.

The server doesn't email people their sign-in links: whoever adds somebody passes the link on. A link is
shown once. The company's own mail server needs `MODULES_SECRET_KEY` on the server, and
whoever runs the server can turn that choice off: see its guide,
[Email and branding](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/email-and-branding.md).

After somebody sets a password from such a link, the server's page has a **Sign in** button when `OFFICE_APP_URL` is
set on the server. Set it to this app's address with `/sign-in` at the end, such as
`https://fleet.example.com/sign-in`, which starts the sign-in without a second press. The app starts it once: if it is
canceled or fails, the app opens as it would have without the link.

## Miles

Trips and loads show miles as **calculated** where the server fills them in, which it does once you name a routing
service. They follow the stops until the trip is completed or the load
invoiced, and drivers paid by the mile are paid by them. Miles that somebody types stay as typed; clearing the box
goes back to the calculated ones. The app asks about miles when some can't be calculated or aren't filled in, when
typed ones are far from the road's, and for the empty miles driven on a trip canceled after dispatch. With the server's built-in highway map alone it suggests miles and fills
none in. Settings, Fleet rules can change this, as can `MILES_FILL` on the server: see its guide,
[Calculated miles](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/computed-miles.md).

### Pay plans

A pay plan holds how a group of drivers is paid: rates, pay schedule, per diem and minimum pay, whatever terminal
they work from. A driver's plan is their own, else their fleet's, else the company default. A driver's own rates and
terms still come before the plan's, and a schedule, per diem or minimum a plan leaves
out is the company's, under Driver pay, Rates. A rate it leaves out isn't paid.

Until you use them, drivers are paid by terminal, as before. **Switch to pay plans**, under Driver pay, Rates, makes
each terminal's pay settings a plan and puts its drivers on it. The app first checks that nobody's pay changes.
**This can't be undone**: terminals keep no pay settings afterwards, and the company's time zone is set to the main
terminal's. Records from OllieFMS v2 can't be imported afterwards, so bring those in first. Choose a plan for drivers
who had no terminal. Making a first plan through the API switches too.

Then, under Driver pay, Rates:

- **Add pay plan** starts from another plan or from a blank one. Archive one once no driver or fleet is on it and it
  isn't the default.
- Put drivers on a plan from its page or from their own pay page, and a fleet under Settings, Fleets. Before you
  save, the app lists whose pay changes and how.
- New rates count for trips dispatched from then on, a new schedule for new statements. A minimum counts for every
  statement not yet approved. Approve open statements before moving a driver to a plan without per diem: days not yet
  approved are lost.

Changing plans takes `pay:write`, and a plan's schedule also `driver-settlements:write`. It needs server commit
`b8d1460` or later; with an older one the app pays by terminal as before. Once a company has switched, don't go back
to an older server. The server's guide: [Pay plans](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/pay-plans.md).

### Per diem

Driver pay, Rates sets meal money for days away from home, for the company and for each terminal (each pay plan, once
you use those); a driver's own is on their pay page. It is paid per day or per mile, is off until you turn it on, and takes `pay:write`. Before
turning it on, give each terminal its location under Settings, Terminals: days are counted from there, or from
where a driver keeps the truck. Only company drivers on a statement of their own are paid it.

The server counts the days. A day it isn't sure of holds up the statement until somebody with
`driver-settlements:write` confirms or corrects it, there or on the driver's pay page, which also has a year of days
on paper: for an owner-operator's taxes, or as an employee's record. "Days may be missing" there names dates the
server didn't count: most often nobody was paid per diem then, the driver had no home place, or they weren't
working for you. Add days by hand if they matter. Up to the IRS limit it is tax-free; what is over is a line of its own, to be paid as wages. A new
amount applies to every day not yet on an approved statement, so approve the old period first.

The company's terms also say where the money comes from, under **Trip pay**:

- **Full rates, per diem on top**: trips pay as before and per diem is extra. This is the default.
- **Lower rates, per diem on top**: trips of drivers on per diem pay a set percent of their mileage,
  percentage, hourly or flat rate, with or without a night away. Extra stops, detention and TONU are paid whole.
- **Same total, part per diem**: the total stays the same and part of it is paid as per diem. The statement takes
  it off the trips' pay, shows what is left as taxable, and adds it back tax-free. The IRS can treat all of this
  per diem as wages, with payroll taxes due (Rev. Rul. 2012-25). Ask your accountant first: the app asks you to
  accept that risk before it saves.

With either of the last two, what is left as wages should still cover the minimum wage, and many states want
drivers told in writing before pay changes. A trip keeps the way it was dispatched with. One
dispatched while its driver wasn't on per diem keeps full rates and gets no per diem where rates are lower; where
the total stays the same, it is included if it isn't on an approved statement yet. With **Only drivers who
join**, a driver is paid per diem once **Joined per diem** is ticked on their pay page; the others keep full rates. Approve open statements before you switch to that, or take a driver off: per diem not yet
on an approved statement is lost for those who haven't joined.

It needs server commit `970dbe4` or later; with an older one the app shows none of it. The missing dates need
`183a997`, and Trip pay and joining need `3516255`. Change those two only once every copy of your server runs that
version, and don't go back to an older one after. The rules, and what the IRS asks for, are in the server's guide:
[Per diem](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/per-diem.md).

### Minimum pay

Driver pay, Rates sets the least a company driver earns in a pay period, before deductions: dollars, or miles with each missing one paid,
per week or per pay period. A driver's pay page gives them a minimum of their own, or none; everybody who isn't a
company driver has only one of their own. Reimbursements, per diem and, unless you say otherwise, bonuses come on top. It is off until you set it, and takes `pay:write`. It counts on pay periods that start on the
day you set it or later, unless you choose an earlier first day, and changing a minimum
in force counts on every statement not yet approved.

A draft shows how the minimum was worked out. When pay is made up and too few days have a trip, it can't be approved
until somebody with `driver-settlements:write` sets how many work days the driver missed, or 0. **More** in the form has the days per week,
what days missed do, what counts, and whether a trip paid later takes back minimum pay for its days. That last one is
on unless you change it: tell drivers first, and note that some states ask for their written agreement.

It needs server commit `03b96b5` or later; with an older one the app shows none of it. Set it only once every copy of
your server runs that version. The rules are in the server's guide:
[Minimum pay](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/minimum-pay.md).

### Bonuses

**Driver pay, Bonuses** needs a server with bonus programs (server PR 221). On an older one it doesn't show.

- **Add program** (`pay:write`): what drivers have to meet, what it pays, and who is in it. **Try** works it out on
  past months and saves nothing; it also needs `driver-settlements:read`. Changed rules count from the next period.
- **Bonuses to review** (`driver-settlements:read`, and `driver-settlements:write` to decide): approve or decline
  several at once. Another amount, or a decline, needs a reason, which the driver reads. An approved bonus goes on
  the driver's next statement. One that lacks something says what, and one whose records changed after the decision
  comes back to the list.
- **Each pay period** pays by each driver's own pay schedule, for example every week. **Look back, days** counts
  accidents and other safety records over more than the period, such as none in 90 days. A driver who misses it sees
  the day they are clear again. Both need server commit `18da7cd` or later on every copy of your server; an older one
  refuses them.
- Approve the last periods before you change a pay schedule or move a driver to another fleet or pay plan: open ones
  are worked out again by how things are then. A driver who joins also gets earlier periods to review: decline those
  from before the move.
- **Excuse**, in a bonus's details, leaves a late stop or late paperwork out of the count.
- Drivers see their own bonuses under **Pay**.

Bonuses go with the **Driver pay** feature. These don't, and are always on for people with `compliance:read`
(`compliance:write` to change them):

- **Compliance, Safety**: accidents, roadside inspections, violations and complaints, each with what the company
  found. An accident counts against a driver only once it is judged preventable. Judge the driving, never the
  reporting (29 CFR 1904.35).
- **Compliance, Scores**: each driver's fuel economy, idling, speeding, hard braking and safety score by month,
  typed in here or sent by a script. A bonus that uses one waits until the month has it.

Who referred a driver is set on the driver's page under **Equipment & drivers** (`drivers:write`).

The rules are in the server's
[Driver bonuses](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/bonuses.md).

### Features

Settings, Features turns off what your company doesn't use, such as fuel tax or driver pay, for somebody with
`system:admin`. Each feature shows what is unfinished in it, and the app names what else goes with it: invoicing
takes receivables, factoring and accounting along. Its menu entries, pages, fields, notifications and buttons go
for everybody within minutes, and its reminders stop. Nothing is deleted: a link to an old record still opens
it, to be read, and what can be taken back, such as an unpaid invoice, still can. **Past records**, beside a
feature that is off, shows its lists. With receivables off an invoice is marked paid on its own page. Turning it
on again brings everything back.

Licenses, medical cards, registrations and annual inspections are always watched, so Compliance stays in the
menu with permits and insurance off. Factoring can't be turned off while a customer, or an open invoice, is
assigned to a factoring company: set those customers to direct billing and collect the invoices or take the
factor off them first. The switches need server commit `e409e0b` or later; with an older one everything is on.
The server's guide has the rules:
[Feature switches](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/feature-switches.md).

### Company

Settings, Company sets the display name and reply-to address.

### Appearance

Settings, Appearance sets the logo and up to two colors: a main color, for buttons and links, and a menu color. Pick
one, take one of the suggested palettes, or use the logo's own colors. The server works out every other shade so that
text can be read, in light and in dark, and the page shows what the office app, truck tablets, the driver app, the
sign-in page and customers' emails will look like before anything is saved.

- Colors for late, at risk and on time never follow the company's.
- The company's colors win over those of the install's [theme](themes.md). **Default colors** goes back to the theme.
- **Theme** sets the office app's name and logo in the menu, its tab icon, font, corners, spacing and menu position for
  this company, from a [theme](themes.md#uploading-a-theme) somebody made. The other apps don't have those.
- People who are signed in see a change within five minutes, or when they open the app again.
- The page before sign-in and the server's sign-in page after it carry the logo and both colors once a display name is
  set. Anyone who opens the app's address can see those. Logos stand on white, so use one made for paper.

This needs system:admin and a server with company palettes (migration 0101). With an older one the page has the logo
and a main color, which only truck tablets and the pages before sign-in use. Theme needs a server with company themes
(migration 0105). The server's guide:
[The brand](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/email-and-branding.md#the-brand).

### Taking your data out

Settings, Export data downloads everything the company has on the server as ZIP files: every record, as
spreadsheets and as data files, and every document and invoice, in parts of up to about 250 MB. **Download all** saves
them one after another, and goes on while you use other pages of the app. Keep the app open until they are saved, and
use a computer: a phone may not have room for a large part. If the browser asks whether the app may download
several files, allow it. A download that breaks off is never saved, and can be started again.

It is for people with the `company:export` scope, which the owner role has. Somebody who was signed in before the
server got the export has to sign in again, and the page offers that. If you set `OLLIEFMS_SCOPE`, add
`olliefms:company:export` to it. With an outside identity provider, give owners the scope there. Every download is in the
server's audit log, and the last 20 are on the page. A reverse proxy in front of the server must allow responses of up
to an hour. The export needs server commit `f07a1b4` or later. See the server's guide,
[Taking the company's records out](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/company-export.md).

### Bringing records in from OllieFMS v2

An owner moves a company from v2 under Settings, Import from v2, in three steps. Do it before switching to
[pay plans](#pay-plans): afterwards the import is refused.

1. **Send the export.** Create a key there, and run the server's `olliefms-v2-export` where v2's data is, with the
   command the page shows. The key only allows importing. It can replace the company's records, so keep it private.
   With an outside identity provider, make the account there, with `olliefms:company:import` only.
2. **Start a trial run.** It saves nothing, takes a minute or two and gives a report: money added up in v2 and here,
   driver pay v2 never marked as paid, loads never billed, and what needs a look. Fix what you can in v2 and send it
   again, or change the choices and start another one.
3. **Import** from the trial run's page. It uses the same export and the same choices, which the page lists,
   and it saves everything or nothing. If the run was set to discard changes, changes made here after it are lost too.
   It can't be undone: it can only be replaced by another import, and only until new records are added.

Afterwards the page lists what is left to do. Delete the export and the key there too. The company must have no records
of its own yet, and its books must not be open.

The page is for people with the `company:import` scope, which the owner role has. Somebody who was signed in before the
server got the import has to sign in again, and the page offers that. If you set `OLLIEFMS_SCOPE`, add
`olliefms:company:import` to it. It needs server commit `ccc77dc` or later. The export and each choice are explained in the
server's guide, [Moving from OllieFMS v2](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/v2-migration.md).

### When a company's account is closed

A server that hosts many companies can suspend one, which refuses every request: the app then says that the account is
suspended, before and after sign-in, and nothing else works. For an app on another address than the server, that needs
the server to list the app in `CORS_ORIGINS`, and a server from after commit `f07a1b4`.

It can also close one, for example when it cancels. Its owners see it coming here and,
in the last two weeks, on every page. Once it is closed, people can still sign in, and see only that the account is
closed. Owners also get the export and, when the server has an `ACCOUNT_URL`, a link to reactivate the account. The app
reads no other records meanwhile, deletes nothing, and opens where people were once the account is active
again. See the server's guide,
[Closing a company](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/tenancy.md#closing-a-company).

### Truck tablets

Settings, Truck tablets pairs a truck's tablet with OllieFMS Cab. **Add tablet** shows a QR code to scan on the
tablet, and the same code to type. It works once, for 15 minutes, and the page says when the tablet has used it. The
address in the QR code is the server's `PUBLIC_BASE_URL`, so tablets must be able to reach that address. For a new or
reset tablet in the same truck, use **Pair again**. If a tablet is lost or stolen, **Retire** it.

Each tablet's row shows when it was last seen, its battery and power, its app version, and how many things it has
saved but not sent, where it says so. A tablet reports about every 5 minutes; an older report shows its age.

**Company features** are what every tablet may do, and how often it sends its location. A truck can have its own.
After an upgrade many trucks may, because each keeps what its tablet could do before: they are listed under Trucks
with their own features, and company changes don't reach them until they are reset. Owners and fleet managers can
change all of this. See the server's guide,
[Truck tablets](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/truck-tablets.md).

## Driver inspection reports

Maintenance, Inspections lists the pre-trip and post-trip reports drivers sign, with a PDF of each for an audit. A
report with a new defect sends a notification, and an unsafe defect takes the truck or trailer out of service until
its last unsafe defect is closed.

Closing a defect certifies it. Finishing a job certifies its linked defects as repaired, and **No repair needed**
certifies that the defect needs none. If a report lists the defect, the person's name and the time go on that report,
and the next driver is asked to review and sign it. The filter **Awaiting review** lists the last report with defects
on each truck or trailer until a driver has signed it, and says who it waits on: the shop ("2 to certify") or a driver
("Driver to review"). Earlier reports still say how many of their defects are to certify. If an inspection finds the
same defect again, it comes back as a new one that links to the first.

**Checklist** is what drivers go through. The standard items stay; add up to 30 of your own for trucks and 30 for
trailers. You also choose there whether drivers are asked for a report every day. Federal rules ask for one only when
something is wrong, so a daily report is your company's own rule, and no trip is held up for a missing one. Owners,
fleet managers, dispatchers and safety can change it.

On truck tablets, inspection reports are off until you turn them on under Settings, Truck tablets. Nobody signs in to
a tablet, so the driver picks their name, and the report says it was signed there. See the server's guide,
[Driver inspection reports](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/inspection-reports.md).

## Facilities and what drivers read

Facilities lists the shippers, receivers and yards that stops use. A driver on a trip to one sees its address,
hours, appointment rules, **driver instructions**, and the contacts marked for drivers. Its **internal notes** are
for the office only. Put gate and dock directions in the driver instructions. Every driver and truck tablet sent
there can read them, so don't put a gate code or a password in them.

Drivers leave tips about a facility at their trip's stops: where the entrance is, parking, restrooms and hazards.
Other drivers see them on their own trips and can confirm them or report them out of date, but don't see who wrote
them. The office sees who did, under Facilities, and can edit or hide a tip. Tips to review are listed there first.

## Notifications

People see what happened under Notifications, and choose there what they hear about. The app can also show it on a
phone or computer while the app is closed. That works once the server has a contact address for the browsers' push services:

```sh
VAPID_SUBJECT=mailto:fleet@example.com
```

Google, Mozilla, Apple or Microsoft, whoever made the person's browser, gets that address and carries each
message, encrypted so that only the browser can read it. The server must be able to reach them: see its guide,
[Notifications](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/notifications-and-webhooks.md).
Each person turns it on for each device, under Notifications and Settings. The app has to be on https for it, and
on an iPhone or iPad it has to be on the Home Screen. Where the browser refuses push, the app
shows them itself while it is open in a tab, and tries push again each time it comes into view. Brave refuses until the
person opens `brave://settings/privacy`, turns on "Use Google services for push messaging" and restarts it: the app says so.

If a push service drops a device, the app turns it on again the next time it is opened there, and says so where that
takes a press. So a device stopped from another one's list also starts again when the app is opened on it. To stop it
for good, turn it off on the device itself or sign out there. For a lost device, sign the person out everywhere.

Signing out turns notifications off on that device. A sign-in that ends by itself doesn't: they go on until another
person signs in there, or somebody presses "Stop notifications on this device" on the sign-in page. On a shared
computer, sign out. Each person can have them on ten devices: another one takes the place of the oldest.

If you serve `dist/` yourself, serve `push.js` and `sw.js` from the top of the app's address, without caching.

## Connecting other software

An owner finds these under Settings:

- **Integrations.** Software that works by itself gets a client id and a secret, and only the access ticked for
  it. An app that people sign in to gets its own entry too. Turning one off shuts it out without touching anybody's
  account. With an outside identity provider, programs are added there instead.
  **All company records** holds two kinds of access that only an owner can give: "Export" downloads everything,
  and "Import from OllieFMS v2" is for the program that
  [moves a company from v2](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/v2-migration.md).
  That one can replace the company's records, so remove it after the move. An owner who doesn't see them was signed in
  before the server had them: sign out and in again.
  If you set `OLLIEFMS_SCOPE`, add `olliefms:company:export` and `olliefms:company:import` to it first.
- **Agents**, such as Claude, appear under Integrations by themselves when a sign-in with one is started, with the
  host each comes from. "Never used" means nobody has finished signing in. They can do at most what their user can,
  and `IDP_CIMD_SCOPES` on the server can limit them further. Turn one off to keep it out: a removed one is back at its next
  sign-in. The server accepts them only with `IDP_CIMD=on`, and `IDP_CIMD_HOSTS` limits whose:
  [Agents](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/agents.md).
- **Modules.** Whoever runs the server installs them, with `OLLIE_MODULES` and `MODULES_SECRET_KEY` on the server:
  [Modules](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/modules.md). Settings lists Modules
  once there is one for the company. An owner then turns them on, sets them up and connects them. The other side sends the browser back to the server first and the server
  sends it on to the app, so the app's address has to be in the server's `CORS_ORIGINS`, as in step 1.
- **Support access.** Whoever runs a server for several companies can look at how one of them is set up:
  [Operator access](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/operator-access.md). That
  company's administrators then find Support access in Settings, with the time, name and reason of the latest 100. The
  export has them all, also while the account is closed.

Each person can have their own notifications sent to another program, under Notifications, Settings and Webhooks. The
server refuses addresses inside your own network unless you list them in `WEBHOOK_ALLOWED_CIDRS`, and `WEBHOOKS=off`
turns webhooks off for everybody. An owner sees everybody's webhooks under Integrations, and can turn one off.

## Updating

Update the server first, then build and start the new version of the app. People with the app open are offered a reload;
it never reloads by itself. Signed-in people stay signed in.

When a server update gives a role more scopes, people already signed in keep the scopes they had. What is new
shows once they sign out and in again.

## Without a connection

The app opens without a connection, and shows the open trips, their plans and the trucks' last positions as they were
when it was last connected, for up to three days. It says how old they are, and nothing can be changed until it is back. That copy stays in the
person's browser. It has the names of the drivers on
those trips and when each plan has them rest, but no rates, pay or other records, and signing out removes it.

## Shared computers

Signing out removes the person's details from that browser and ends their
session on the server. If the server can't be reached, the app says so and keeps
the person signed in until they try again or choose to leave this device only.
Closing the tab doesn't sign anyone out.
