# CLAUDE.md

This file guides coding agents that work in this repository.

## What this is

An Obsidian plugin that adds previous and next arrows to `> [!periodic]` callouts in periodic notes: daily, weekly, monthly, quarterly, yearly and user-defined kinds such as seasons. The user writes the callout body. The plugin adds the arrows, or a warning when it cannot offer them, and resolves, opens and creates the adjacent note. It does not change the callout's Markdown.

## Commands

Use Node 22.

- `npm ci` installs the locked dependencies.
- `npm run dev` rebuilds `main.js` on every change.
- `npm run build` runs the typecheck and writes the production bundle.
- `npm test` runs vitest. For one file use `npx vitest run test/period.math.test.ts`, for one test `npx vitest run -t "<name>"`.
- `npm run lint` runs eslint with `eslint-plugin-obsidianmd` and typed typescript-eslint rules.

## Manual testing

Use a separate test vault, never one with notes you care about, because the arrows create files. The repository root is the plugin folder. Symlink it to `<test-vault>/.obsidian/plugins/periodic-header-callout`, or copy `main.js`, `manifest.json` and `styles.css` there. After a rebuild, disable and enable the plugin under Settings, Community plugins. `data.json` in the repository root is the live settings file of a symlinked vault and is ignored by git.

## Releases

Pushing a tag runs `.github/workflows/release.yml`. It stops unless the tag equals the version in `manifest.json` and the other version files agree, then tests, builds, lints, attests the assets and creates a draft release. To change the version, run `npm version <x.y.z> --no-git-tag-version`, which also runs `version-bump.mjs` for `manifest.json` and `versions.json`. Without that flag npm creates a `v` tag, which the workflow rejects. [docs/publishing.md](docs/publishing.md) has the release steps.

## Architecture

- `src/period/` has no DOM or vault access.
  - `types.ts` holds `PeriodKind` and the built-in defaults.
  - `math.ts` parses strictly, snaps and shifts periods, formats titles and paths, and validates kinds, using Obsidian's `moment`.
  - `discover.ts` decides which period a note is. Kinds with the deepest matching folder go first, and tied matches must agree on dates and target paths or the note is ambiguous. A pinned kind reads the note itself first, then takes the date from a unique other kind. An unknown or disabled pin never falls back.
  - `resolve.ts` turns that into one adjacent target and reports tied kinds whose templates differ.
- `src/settings/model.ts` turns any persisted shape into valid `Settings`. `effectiveKinds` merges user overrides over values detected from other plugins over defaults. A detected template counts only after opt-in. A custom kind keeps its id when renamed, and ids never collide with built-ins.
- `src/settings/store.ts` decides when `data.json` may be replaced. It reads every write back, because Obsidian hides write errors, keeps the last verified settings while the file cannot be read, and writes external settings back when a local write replaced them.
- `src/settings/tab.ts` is the settings tab. Invalid input in a guarded field never reaches the settings, and a new custom kind stays a draft until it has a name.
- `src/vault/`
  - `detect.ts` is the only reader of the Periodic Notes and core Daily notes settings. They are undocumented, so every access is shape-checked.
  - `notes.ts` opens a target, or creates it first. Concurrent requests for one path share one operation.
  - `create.ts` refuses case-only collisions and uses `FileManager.createNewNote` where the running Obsidian has it.
  - `template.ts` renders the core `{{date}}` style tokens.
  - `templater.ts` reads Templater's new-file trigger for checked versions and calls Templater through undocumented API. `notes.ts` makes that call only after opt-in and with the trigger off.
- `src/render/enhance.ts` holds the post-processor and `PeriodicNavChild`. It adds two `button.phc-nav` elements that carry their data as `data-phc-*` attributes, or a `.phc-warning`. `refreshCallouts` resolves every callout again after vault and settings changes, `updateSources` follows renames and deletes, and `cleanupAll` removes everything on unload.
- `src/render/click.ts` is the delegated capture-phase click handler. `src/render/bodyState.ts` publishes the arrow style as a body class and CSS variables.
- `src/main.ts` wires the post-processor, one click listener per window document, vault events, commands and the settings tab. It resolves a clicked arrow again and opens nothing if the result differs from what the arrow showed.
- `styles.css` holds all layout and animation in classes prefixed `phc-`.

## Rules that must hold

**Live Preview clones rendered callout DOM.** Classes and attributes survive the clone. Element references and listeners do not. So buttons get no listeners, code stores no element references, and state changes go through attributes on the live DOM or through body-level classes and variables. `refreshCallouts` queries the document, which reaches clones. A detached clone can outlive its source file, so each source file has an id that clicks and refreshes compare.

**Cleanup contract.** `PeriodicNavChild.onunload` fires on DOM detachment only, not when the plugin is disabled. `main.ts` therefore runs `cleanupAll` for every hooked window document when a window closes or the plugin unloads.

**Dates.** Source code imports `moment` only from `obsidian`. Tests alias `obsidian` to `test/mocks/obsidian.ts`, which re-exports the copy of `moment` that the `obsidian` package depends on, pinned to Obsidian's version. Do not add `moment` to `package.json`, because Obsidian's directory review may reject it there. Locale weeks such as `gggg-[W]ww` follow Obsidian's locale, as the Periodic Notes plugin does. Formats with ISO week tokens such as `GGGG-[W]WW` start weeks on Monday.

**Versions of Obsidian.** `manifest.json` declares the minimum. Feature-detect APIs added after it, as `create.ts` and `templater.ts` do.

**Icons.** `lucide-calendar-range` does not exist in Obsidian's icon set. The callout icon is `lucide-calendar-days`.

The settings tab is imperative and uses `display()`, because the declarative settings API of Obsidian 1.13 cannot express the custom-kind list and the placeholders that depend on detection. `eslint.config.mjs` states the reason for each lint exception.
