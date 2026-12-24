# Widgets and screens

An extension adds a card to every trip's or load's page, or a page of its own to the menu. It is a web
page that the app shows in a sealed frame. The app isn't changed or rebuilt to use one.

[examples/extensions/detention](../examples/extensions/detention) is a complete one: a card that shows how
long each stop held the truck, with anything past two hours marked.

This is version 1 of the interface. An extension that uses the app only through it can be private and
under any terms ([the exception](../LICENSE-EXTENSION-EXCEPTION.md)). It may include the example's
`olliefms.js`. The rest of the example is the app's own code, under the app's license.

## Before you add one

- **It sees what you let it read.** It can ask for the server reads its entry lists and no others, and
  gets only what the signed-in person may see. It can't change anything on the server, and never gets the
  person's sign-in.
- **List only publishers you trust with that data.** Any extension could send what it
  reads to somebody else. The seal makes that harder for one in your `/extensions/` folder, but doesn't rule
  it out. Driver records include birth dates and license numbers.
- **A person types into it at their own risk.** For a few seconds after a click in one, it can pull the
  keyboard back to itself.
- **One on a publisher's host can change at any time.** Copy the files to your own host to decide when
  they change.

## Add one

Put its files where the app serves them, with a list of the extensions you use, and name the list:

```sh
docker run -d -p 8080:8080 -e OLLIEFMS_SERVER=https://api.example.com \
  -v "$PWD/extensions:/srv/app/extensions:ro" \
  -e OLLIEFMS_EXTENSIONS=/extensions/list.json olliefms-app
```

To try the example, mount `examples/extensions` there and name `/extensions/detention/extensions.json`.

```json
{
  "format": 1,
  "extensions": [
    {
      "id": "detention",
      "name": "Detention",
      "publisher": "OllieFMS examples",
      "version": "1.0",
      "url": "/extensions/detention/index.html",
      "places": ["trip"],
      "reads": ["trips.get"]
    }
  ]
}
```

| Entry                          | What it takes                                                                                                                                                                                                                                                                       |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                           | Lowercase letters, digits and hyphens, starting with a letter. Each only once                                                                                                                                                                                                       |
| `name`, `publisher`, `version` | Shown to people. The name is the card's title or the menu's link. The About screen shows all three                                                                                                                                                                                  |
| `url`                          | Its page: under `/extensions/` on the app's own address, or on another host with `https://`                                                                                                                                                                                         |
| `places`                       | Any of `menu`, `trip` and `load`                                                                                                                                                                                                                                                    |
| `reads`                        | The server operations it may ask for, by the ids in the server's `openapi.json`. Only `GET` operations that answer with JSON and that this version of the app knows. How the server is run, sign-ins, webhooks and tracking links are never offered. Leave it empty (`[]`) for none |

All of them are required. The list must be on the app's own address and can hold 20 extensions.

- **For another host,** also add it to `OLLIEFMS_EXTENSION_HOSTS`, separated by spaces, such as
  `https://widgets.example.com`. Without it the browser refuses the page and the app says it "didn't open".
- **People see one only if their access covers everything in `reads`.** A card that reads invoices never
  shows to somebody who can't.
- **If anything in the list is wrong, none are used,** and the About screen lists what needs fixing.

Changes show the next time someone opens the app. Extensions need a connection.

## Write one

An extension is a page with its own script, in any language or framework that runs in a browser. Its frame
has no cookies or storage, and can't open windows, submit forms or reach the app's page. Under
`/extensions/` it can load files from the app's own address only, and no inline scripts. Name its files
relative to its page.

[olliefms.js](../examples/extensions/detention/olliefms.js) in the example does everything below:

```js
olliefms.onContext(async ({ record }) => {
  const trip = await olliefms.read("trips.get", { path: { id: record.id } });
  document.body.textContent = trip.tripNumber;
});
```

### What the app says

When the page has loaded, the app sends its window one message, with a `MessagePort` in `event.ports[0]`.
Everything after that goes over the port. Check that `event.source` is `parent`.

| Entry      | What it holds                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `type`     | `olliefms` the first time, then `context` when the record or the look changes                                                           |
| `version`  | `1`                                                                                                                                     |
| `place`    | `menu`, `trip` or `load`                                                                                                                |
| `record`   | `{ "kind": "trip", "id": "…" }`, or `null` in the menu                                                                                  |
| `timeZone` | The reader's time zone. Stops have their own                                                                                            |
| `mode`     | `light` or `dark`                                                                                                                       |
| `colors`   | The colors in use, the company's or the theme's, by [name](themes.md#colours). The helper makes `textMuted` the variable `--text-muted` |
| `radius`   | The theme's round corners, in pixels                                                                                                    |

### What it can ask

- **Read:** `{ "type": "read", "id": 1, "operation": "trips.get", "input": { "path": { "id": "…" }, "query": {} } }`.
  The answer has the same `id`: `{ "type": "answer", "id": 1, "ok": true, "value": … }`, or `"ok": false` with
  an `error` of `code`, `message` and, from the server, `status`. The app's own codes are `not-allowed`,
  `bad-input`, `too-many` and `failed`. It answers 6 reads at once and 120 a minute.
- **Set its height:** `{ "type": "height", "height": 240 }`, in pixels, up to 4,000. A card is 150 until told.
- **Go to a page of the app:** `{ "type": "open", "path": "/trips" }`. It works only while the person is in
  the frame and no form is open, so answer a click with it.

Say something within 15 seconds of the first message, such as the height, or the app reports that the
extension didn't open.

Put names and notes on the page with `textContent`, never `innerHTML`: people and customers type them.
