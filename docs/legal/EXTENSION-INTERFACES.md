# Designated Extension Interfaces

This file designates the Extension Interfaces for the OllieFMS App Extension
Exception (`LICENSE-EXTENSION-EXCEPTION.md`), as its section 1 provides. Only OG
Holdings US, Inc. changes this designation, and only in this file in the
official source repository; a change applies to versions of the Program
released after it.

This version of the Program is under version 1.1 of the exception.

## Current designation

1. **The theme format**, version 1 (`THEME_FORMAT`): the `theme.json` file and
   the files it names, as `docs/themes.md` documents, selected by the `theme`
   setting of `config.json`, or supplied by the OllieFMS server as the company's
   theme. The default values in `src/theme/builtin.ts` and the files under
   `examples/themes/` are provided for themes to copy.
2. **The widget interface**, version 1: the list of extensions and the messages
   between the app and a frame, as `docs/extensions.md` documents, selected by
   the `extensions` setting. The helper `olliefms.js` in the example is provided
   for extensions to use.
3. **The chrome interface**, version 1: the description file of a chrome module
   and the messages between the app and the module's frames, as `docs/chrome.md`
   documents, selected by the `chrome` setting of `config.json` or supplied by
   the OllieFMS server for a company. The helper and the files under
   `examples/chrome/` are provided for modules to copy and change.

## Not yet designated

The provider interface doesn't exist yet. Until it is listed above, no work can
rely on the exception for it.
