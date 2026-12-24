# Themes

A theme gives an install its own name, logo, colours, font, spacing and menu
position. It is a folder with a `theme.json` and the files it names. There is no
code in a theme and the app isn't rebuilt to use one, so a theme isn't a change
to the app: it can be private and under any terms
([the exception](../LICENSE-EXTENSION-EXCEPTION.md)).

[examples/themes/tallgrass](../examples/themes/tallgrass) is a complete one to
copy.

There are two ways to use one:

- **For one company:** an administrator uploads it in the app, under Settings, Appearance. Nothing is deployed.
- **For the whole install:** put it where the app is hosted. Every company on it gets that look, and a company's own
  theme goes over it.

## Uploading a theme

Settings, Appearance, Theme takes the folder, or a ZIP file of it. The page checks it and previews it, and nobody else
sees anything until **Save**. **Default look** takes it off again. Everybody has a change within five minutes, or when
they open the app again.

- **Colors** aren't taken from an uploaded theme: a company sets its own under Colors, and those reach the tablet,
  the driver app and emails too. The page offers the theme's `accent` and `nav` as the main and menu color.
- **`brand.manifest`** is left out, so the installed app keeps the install's name and icon.
- **Pictures** are turned into PNGs of at most 1024 pixels where they have to be, and SVGs always.
- **Fonts** are WOFF2 files of at most 512 KB, four at most, and all files together at most 2 MB. Anybody who opens the
  app's address can fetch them, so the page asks whether your font license allows use on websites.
- What it leaves out stays as the install's theme has it, but with a name or logo of its own the install's logo isn't
  shown. A theme with a logo and no `brand.name` gets the company's name.

It needs the `system:admin` scope and a server that takes themes: its operator can switch them off
(`COMPANY_THEMES`), and the page then has no Theme. If this version of the app can't use a company's theme, it shows
the install's and the About screen says why. If you host the app without our image, let its `font-src` policy reach
the server ([Without Docker](self-hosting.md#without-docker)).

## A theme for the whole install

Put the folder where the app can serve it and name its `theme.json`:

```sh
docker run -d -p 8080:8080 -e OLLIEFMS_SERVER=https://api.example.com \
  -v "$PWD/acme:/srv/app/themes/acme:ro" \
  -e OLLIEFMS_THEME=/themes/acme/theme.json olliefms-app
```

It must be on the app's own address. Changes show the next time someone
opens the app.

**If anything in it is wrong, the app uses the built-in theme** and the
About screen lists everything that needs fixing.

## The format, version 1

Only `format` and `name` are required. The built-in theme fills in the rest.

| Entry                          | What it takes                                                                                                                                                                                                                                              |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`                       | `1`                                                                                                                                                                                                                                                        |
| `name`                         | What the theme is called, up to 60 characters. Shown on the About screen                                                                                                                                                                                   |
| `publisher`, `version`         | Who made it, and its version. Shown on the About screen                                                                                                                                                                                                    |
| `brand.name`                   | Your name for the app, up to 40 characters                                                                                                                                                                                                                 |
| `brand.logo`, `brand.logoDark` | Logos for light and dark backgrounds: `.svg`, `.png` or `.webp`, shown up to 180 by 40 pixels                                                                                                                                                              |
| `brand.icon`                   | The browser tab's icon                                                                                                                                                                                                                                     |
| `brand.manifest`               | A [web app manifest](https://developer.mozilla.org/docs/Web/Progressive_web_apps/Manifest), which sets the name and icons of the installed app. Copy the [built-in one](../public/manifest.webmanifest) and keep `id`, `start_url` and `scope` as they are |
| `colors.light`, `colors.dark`  | Colours, below. With only one of the two, the app always uses it                                                                                                                                                                                           |
| `font.family`                  | A font's name: letters, digits, spaces and hyphens                                                                                                                                                                                                         |
| `font.files`                   | A list of `{ "src": "acme.woff2", "weight": "300 900", "style": "normal" }`. Leave it out for a font that computers already have                                                                                                                           |
| `radius`                       | How round corners are, from 0 to 24                                                                                                                                                                                                                        |
| `density`                      | `comfortable` or `compact`. Both fit a lot on a computer screen, `compact` the most. Phones keep larger buttons                                                                                                                                            |
| `navigation`                   | `side` or `top`: where the menu is on a computer. Phones have a bar along the bottom                                                                                                                                                                       |

The page before sign-in shows the company's own name, logo and colors where it has set them
([Appearance](self-hosting.md#appearance)), with `brand.name` below, and otherwise the theme's logo or icon.

Files are named relative to `theme.json` and must be in its folder or below.
Entries the format doesn't have are refused.

### Colours

Each is written as `#rrggbb`.

| Colour                                                  | Where it is used                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------------------- |
| `background`, `surface`, `sunken`                       | The page, cards on it, and wells or empty tracks                          |
| `text`, `textMuted`                                     | Text, and less important text                                             |
| `border`, `control`                                     | Dividing lines, and the outline of boxes and buttons                      |
| `accent`, `onAccent`                                    | Main buttons, and the text on them                                        |
| `accentSoft`                                            | The background of the chosen item                                         |
| `link`                                                  | Links and the keyboard focus ring                                         |
| `nav`, `onNav`, `onNavMuted`                            | The menu, and its text                                                    |
| `navField`                                              | A menu entry under the pointer                                            |
| `navActive`, `onNavActive`                              | The menu entry of the current section                                     |
| `danger`, `warning`, `success` and the same with `Soft` | Text for problems, warnings and good news, and the background behind each |

Once somebody is signed in, colors that their company chose in Settings, Appearance go over all of these but
`danger`, `warning`, `success` and their `Soft` ones.

The app checks that text can be read: 4.5 to 1 contrast for text and 3 to 1 for
`control`, as WCAG 2.2 AA asks. A theme that fails is refused, with the pair and
its contrast. A palette with only some colours is checked together with the
built-in ones that fill it in.

## What a theme can't change

- **The About screen's notices.** Copyright, licence and source link stay, in the
  app's own font, and the exception depends on them.
- **What the app does**, or what anyone may see.
- **The sign-in page.** The server shows that, and it uses the logo set there.

Your logo and name may replace ours. [TRADEMARKS.md](../TRADEMARKS.md) covers
using the OllieFMS name.
