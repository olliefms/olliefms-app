# Chrome modules

A chrome module replaces the app's bars and menu with your own: a top bar, the side menu, the line at the top of
each page, or a phone's bottom bar. It is a small web page of yours for each, which the app shows in a sealed
frame. The app isn't changed or rebuilt to use one, and its pages, forms and sign-in stay its own.

For colors, fonts and a logo you need no code: use a [theme](themes.md). To add a card or a page, use a
[widget or screen](extensions.md).

[examples/chrome/one-line](../examples/chrome/one-line) is a complete one. It puts each page's title, tabs and
buttons on one line with a search over everything, notifications, a list of your other apps and the account.

This is version 1 of the interface. A module that uses the app only through it can be private and under any
terms ([the exception](../LICENSE-EXTENSION-EXCEPTION.md)). Copy and change the example freely.

## Before you use one

On your own server, you answer for the module you install. The seal limits what a mistake or bad code can do:

- **It can't change a record or see a sign-in.** It can press only the page buttons that open a page or a form,
  and only right after the person clicks or types.
- **It sees what it shows:** page titles, the menu, the person's name, search results, their own list of apps with
  its addresses, and the reads you list.
- **It could still send that out.** The browser refuses it ordinary requests to other sites, but not WebRTC
  connections, and it can put data in a link to a site in `links` that somebody clicks. Read the code for
  `RTCPeerConnection`, and for what it adds to links.
- **It can take the keyboard.** For a few seconds after a click in it, it can pull the keyboard back to itself, and
  so read what is typed next or leave a page with an unsaved form.
- **It can mislead.** It draws what people take for the app, and could ask for a password. The app never asks
  for one in a bar or menu.
- **A stuck one can freeze the page** in browsers that run sealed frames together with the app.

If it doesn't open within 5 seconds, stops answering, or there is no connection when the app opens, the app shows
its standard layout. Two ways out are always there: **Use the standard layout** at the foot of every page, and
the app's address with `?layout=standard` after it. Either lasts in that browser until the person chooses the
custom layout again.

## Add one

Put its files under `/extensions/` and name its description:

```sh
docker run -d -p 8080:8080 -e OLLIEFMS_SERVER=https://api.example.com \
  -v "$PWD/one-line:/srv/app/extensions/one-line:ro" \
  -e OLLIEFMS_CHROME=/extensions/one-line/chrome.json olliefms-app
```

On a server for several companies, each can have its own instead: whoever runs the server
[names it](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/chrome-modules.md). It takes the place
of the app's own setting for that company, whose administrators can turn it off and on under Settings, Appearance.
While it is off, the app's own setting applies, or else the standard layout. An open app follows within five minutes.

An app takes one module at a time. If anything in the description is wrong, the standard layout is used, and the About
screen says what needs fixing. About also names the module, its publisher and its version. Changes to its files
show the next time someone opens the app.

```json
{
  "format": 1,
  "id": "one-line",
  "name": "One-line bar",
  "publisher": "Acme Freight",
  "version": "1.0",
  "areas": {
    "line": {
      "url": "index.html",
      "height": 44,
      "phoneHeight": 48,
      "takes": ["tabs", "buttons"],
      "phoneTakes": []
    }
  },
  "links": ["https://handbook.example.com"],
  "settings": {
    "apps": [{ "name": "Handbook", "url": "https://handbook.example.com/" }]
  }
}
```

| Entry                          | What it takes                                                                                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `format`                       | `1`                                                                                                                              |
| `id`                           | Lowercase letters, digits and hyphens, starting with a letter                                                                    |
| `name`, `publisher`, `version` | Shown on the About screen                                                                                                        |
| `areas`                        | What it draws, at least one: see below. The app draws the rest                                                                   |
| `reads`                        | Optional. The server operations it may ask for, on the same terms as a [widget's](extensions.md#add-one). Search needs none      |
| `links`                        | Optional. Up to 50 other sites it can open, each by its full `https://` name with no path                                        |
| `settings`                     | Optional. An object for the module itself, up to 20,000 characters. Everyone who can reach the app can read it: no secrets in it |

| Area     | Where                        | Its entries                                                                   |
| -------- | ---------------------------- | ----------------------------------------------------------------------------- |
| `top`    | Across the top of everything | `url`, `height` from 24 to 120, `phoneHeight`, `slash`                        |
| `menu`   | The side menu, on a computer | `url`, `width` from 40 to 360, `slash`                                        |
| `line`   | The top of each page         | `url`, `height` from 24 to 120, `phoneHeight`, `slash`, `takes`, `phoneTakes` |
| `bottom` | Along the bottom, on a phone | `url`, `height` from 40 to 120                                                |

- `url` is a page under `/extensions/`, relative to the description. No other site can be used.
- Sizes are in pixels. `phoneHeight` is the same as `height` when left out. A phone is a screen up to 760 pixels wide.
- `line` always takes over the page's title. `takes` can add `tabs` and `buttons`, which the page then no longer
  shows, and `phoneTakes` says the same for phones. A record's own page keeps its headline and buttons, but
  not its number or name a second time; on a phone, a headline that is only the name stays.
- `slash` sends the "/" key there, for a search box. A person can turn that off under Your account.

## Write one

Each area is a page with its own script, in any language or framework that runs in a browser. Its frame has no
cookies or storage, and can't open windows, submit forms or reach the app's page. It can load files from the
app's own address only, and no inline scripts. Name its files relative to its page.

[olliefms-chrome.js](../examples/chrome/one-line/olliefms-chrome.js) in the example does everything below:

```js
olliefms.onContext(({ page }) => {
  document.querySelector("h2").textContent = page.title;
});
const { groups } = await olliefms.search("houston");
```

### What the app says

When the page has loaded, the app sends its window one message, with a `MessagePort` in `event.ports[0]`.
Everything after that goes over the port. Check that `event.source` is `parent`.

| Entry                                  | What it holds                                                                                                                                                                                                               |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`                                 | `olliefms` the first time, then `context` when anything below changes                                                                                                                                                       |
| `version`                              | `1`                                                                                                                                                                                                                         |
| `area`, `phone`                        | Which area this is, and whether the screen is a phone's                                                                                                                                                                     |
| `app`                                  | `{ "name": "…" }`, from the theme                                                                                                                                                                                           |
| `person`                               | `{ "name": "…", "unread": 3 }`. `unread` is `null` for somebody who gets no notifications                                                                                                                                   |
| `apps`                                 | The person's own apps, `null`, or left out: see [below](#a-list-of-your-other-apps)                                                                                                                                         |
| `page`                                 | `title`; `path`, the way back, each a `label` and `path`, the outermost first and the page one step back last; `tabs`, each an `id`, `label` and `current`; `buttons`, each an `id`, `label`, `icon`, `main` and `disabled` |
| `menu`                                 | Groups with a `name` or `null` and `links`, each a `path`, `label`, `icon`, `count`, `current` and `bar`. The last group is notifications, settings, the account and About                                                  |
| `settings`                             | The description's own                                                                                                                                                                                                       |
| `timeZone`, `mode`, `colors`, `radius` | As for a [widget](extensions.md#what-the-app-says)                                                                                                                                                                          |

An `icon` is the outline of a 24-by-24 SVG path, except in `apps`. `bar` marks the links the app's own phone bar would show. Only
what this person may use is in `menu` and `page`.

It also sends `{ "type": "font", "family": "…", "files": [{ "data", "weight", "style" }] }` with the theme's font,
and again when a company's theme with another one is saved, `{ "type": "ping" }` every 10 seconds, `{ "type": "slash" }` when "/" was typed, and `{ "type": "shrunk" }` when
it has put a grown frame back or would not let it grow.

### What a module can ask

Say something within 5 seconds of the first message, such as `{ "type": "ready" }`, and answer every `ping` within
5 seconds. `{ "type": "pong" }` will do.

| Message                                         | What it does                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `{ "type": "open", "path": "/trips" }`          | Goes to a page of the app                                                                                           |
| `{ "type": "tab", "id": "…" }`                  | Opens one of `page.tabs`                                                                                            |
| `{ "type": "press", "id": "…" }`                | Presses one of `page.buttons`                                                                                       |
| `{ "type": "link", "url": "https://…" }`        | Opens one of `apps`, by its exact `url`, or a page of a site in `links`, in a new tab                               |
| `{ "type": "sign-out" }`                        | Signs the person out                                                                                                |
| `{ "type": "grow", "open": true }`              | Lets the frame reach over the whole page, for something that drops down. `false` puts it back                       |
| `{ "type": "search", "id": 1, "q": "houston" }` | Searches everything the person may see: trips, loads, customers, facilities, drivers, trucks, trailers and invoices |
| `{ "type": "read", "id": 2, "operation": "…" }` | A server read, as for a [widget](extensions.md#what-it-can-ask)                                                     |

- `open` and `grow` work only while the person is in the frame and no dialog is open. `tab`, `press`, `link` and
  `sign-out` also need a click or a key just before, and don't work for 5 seconds after a `slash`.
- A grown frame has a clear background, so draw only what drops down. A click beside that goes to the frame:
  answer it, and Escape, with `"open": false`. The app puts the frame back when the keyboard leaves it or the
  person goes to another page.
- A search takes 2 to 64 letters and answers up to five of each kind, as `groups` with a `name`, an `icon` and
  `items` of `title`, `detail` and `path`. `partial` is `true` when a list couldn't be searched. A later search
  replaces one still running, whose error has the code `replaced`. It answers 60 a minute.
- Answers and errors are the same as for a widget.
- Buttons that save at once, such as "Mark all read", stay on the page and are never in `page.buttons`.

Put names and notes on the page with `textContent`, never `innerHTML`: people and customers type them. Give
every icon button a label, and keep everything reachable by keyboard.

### A list of your other apps

A selector can show each person their own apps, or everyone the same ones. The example uses the first when there is
one, and the second otherwise.

- **Each person's own:** if your company's sign-in server sends a list
  ([how](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/company-sign-in.md#a-list-of-the-persons-apps)),
  `apps` holds it, in its order: a `name`, a `url`, and an `icon`, a `data:` address of a picture or `null`. These
  needn't be in `links`. A new app shows the next time they sign in through the company. Put no secrets in an address.
  - `[]`: they have no apps.
  - `null`: there is no list. They came in with a password or passkey, your sign-in server sends none, or it is more
    than 30 days since this browser last saw the OllieFMS sign-in page.
  - Left out: not known yet, or it couldn't be read. Show nothing, so that nobody sees the wrong apps for a moment.
- **The same for everyone:** `settings.apps` in the description. In the example each has a `name` and a `url`, whose
  site must be in `links`, an `icon` if you like, the name of an image beside the page, and a `section`, such as
  `billing`, to show it only to people who have that section. Leave `settings.apps` out to show no selector to people
  without a list of their own.

This tidies the list. It keeps nobody out: each app needs its own sign-in.
