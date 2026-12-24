# OllieFMS App Extension Exception, version 1.1

Copyright (C) 2026 OG Holdings US, Inc.

This is an additional permission under section 7 of the GNU Affero General
Public License, version 3 (the "AGPL"). OG Holdings US, Inc., the copyright
holder of the OllieFMS app (the "Program"), gives it in addition to the AGPL.
It takes away none of your rights under the AGPL. Words defined in the AGPL
("convey", "modify", "Corresponding Source", "work based on") have the same
meaning here.

## 0. Purpose

An installation of the Program can be given a different appearance, can use a
different provider for a service such as maps, can show widgets and screens made
by others, and can have its menus and bars drawn by others. This exception lets
anyone make such extensions and convey or run them under licence terms of their
own choosing, open or proprietary, while the Program itself, and every change to
it, stays under the AGPL.

## 1. Definitions

- **Extension Interfaces**: the theme format, the provider interface, the widget
  interface and the chrome interface, each as designated in the file
  `docs/legal/EXTENSION-INTERFACES.md` of the official OllieFMS app source
  repository published by OG Holdings US, Inc., in the released version of the
  Program the extension is used with. A designation made anywhere else,
  including in a copy or fork of that file, has no effect. An interface not yet
  designated there is not covered.
- **Theme**: a set of settings, images, fonts and other data in the designated
  theme format, which contains no program code and which the Program reads to
  decide its appearance, name and layout.
- **Independent Extension**: a Theme, or another work that
  1. is loaded or displayed by the Program only through an Extension Interface;
  2. interacts with the Program only through an Extension Interface, or with an
     OllieFMS server through its public network API as any client may;
  3. contains no part of the Program, and is not otherwise based on the
     Program, except for declarations, types, helpers, templates and default
     values that an Extension Interface provides for extensions to use; and
  4. does not modify, patch, wrap or replace any part of the Program, on disk
     or in memory, including by altering its pages, styles or objects, except
     by means an Extension Interface offers.
- **Combined Work**: the Program, or a modified version of it that keeps this
  exception, together with one or more Independent Extensions, whether loaded
  and run together, conveyed together, or offered together to users over a
  network.

## 2. The permission

You may run, convey, and let users interact over a network with a Combined
Work, and you may convey an Independent Extension on its own, under terms of
your choice for each Independent Extension, without those Independent
Extensions becoming subject to the AGPL. In particular:

- selecting, configuring or supplying an Independent Extension is not, by
  itself, a modification of the Program;
- the Corresponding Source of the Program, or of a Combined Work, need not
  include any Independent Extension or its source code; and
- where AGPL section 13 requires you to offer Corresponding Source, it requires
  that of the Program as you modified it, not of the Independent Extensions it
  uses.

This permission applies only while:

1. the Program, and every modification of it in the Combined Work, remains
   under the AGPL, and you meet the AGPL's terms for it, including offering its
   Corresponding Source to users who interact with a modified version over a
   network (AGPL section 13);
2. the Program's About screen stays reachable by every user from within the
   Program, and shows the Program's copyright notice, its licence, the absence
   of warranty and a working link to the Corresponding Source of the version in
   use, and no Independent Extension hides, removes or contradicts them;
3. you do not claim that an Independent Extension is part of the Program, or
   that OG Holdings US, Inc. wrote, endorses, certifies or supports it, unless
   that is true; and
4. users can learn from within the Program which Independent Extensions other
   than Themes it uses, with their names, publishers and versions.

## 3. What this permission does not cover

- A change to the Program's own source, including its screens, components and
  built-in theme files, or a work that fails any part of the definition of an
  Independent Extension, is a modification of the Program or a work based on
  it, and is covered by the AGPL alone. Values from the built-in theme may be
  copied into a Theme as section 1 allows.
- Code copied from the Program into an extension, other than what an Extension
  Interface provides for that purpose, makes that extension a work based on the
  Program.
- This exception grants no trademark rights, and no patent licence beyond what
  the AGPL grants. A Theme may replace the OllieFMS name and logo; using them
  is governed by the Program's trademark policy.
- This exception does not license any Independent Extension. Each extension's
  own licence governs it.

## 4. Modified versions of the Program

When you convey a copy of the Program or a work based on it, you may, at your
option, remove this additional permission from that copy, as AGPL section 7
allows. If you keep it, the permission continues to apply to your modified
version, but only for extensions that use the Extension Interfaces as
designated for the version of the Program yours is based on; changes you make
to files of the Extension Interfaces are modifications of the Program and stay
under the AGPL.

## 5. Versions

OG Holdings US, Inc. may publish revised versions of this exception and revised
designations of the Extension Interfaces. Each released version of the Program
states which version of this exception applies to it, and a revision never
withdraws the permission from versions of the Program already released. An
Independent Extension that met the terms of this exception for a given version
of the Program may go on being used and conveyed with that version under those
terms.
