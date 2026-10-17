# Vendored code

The three generators the game is built on are copied into `src/vendor/` rather than installed, so
they can be patched for the game and built with it (DESIGN §15.2). This file records where each
copy came from and every change made to it, so a newer upstream version can be copied in and
patched again.

Rules:

- Keep the upstream file layout and code style.
- Mark every change in the code with `// SWING:` and a one-line reason.
- List every change here, with the reason.
- Record the upstream commit a copy was taken from.

## `src/vendor/tinyplanet`

- **Upstream:** Tinyplanet `src/` (core, planet, render) at `ca47de3`.
- **Patches:** *(none yet)*

## `src/vendor/roads`

- **Upstream:** Spline-road-mesh `src/` at `49f60e7`.
- **Patches:** *(none yet)*
- **Visibility:** the upstream repository is private. See PLAN §7 before pushing this directory.

## `src/vendor/storey`

- **Upstream:** BuildingInterior `prototype/index.html` at `b4210b9`. Only the generation part of
  the page is used, lifted into modules.
- **Patches:** *(none yet)*
- **Licence note:** BuildingInterior's Unity packages are marked Triband-internal. The prototype
  has no notice of its own.
