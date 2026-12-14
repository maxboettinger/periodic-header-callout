# Periodic Header Callout

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Use the arrows on a `> [!periodic]` callout to open the adjacent day, week, month, quarter, year or custom period. Previous on Monday goes to Sunday, even if Friday is your last entry.

![A weekly note's periodic callout with a previous arrow on the left and a dimmed next arrow on the right](docs/img/weekly-reading-view.png)

## Quick start

With the plugin enabled and its default settings, create `2026-03-01.md` and `2026-03-02.md` in the same folder. Put this line in each note.

```markdown
> [!periodic]
```

The arrows step between the two notes. **Previous** on `2026-03-01` is dimmed, and clicking it creates `2026-02-28.md` in that folder without asking. Cmd/Ctrl-click opens a target in a new tab.

A normal click opens the target in the tab you clicked. If that tab is pinned, or closes or changes notes while the target is being prepared, the target opens in a new tab.

You can add your own links and text. The plugin leaves the Markdown untouched.

```markdown
> [!periodic] 🍁 [[26-Fall Season]] / 🗓️ [[2026-09]] / 📅 [[2026-W37]]
```

## Install

The plugin is not in the Obsidian community directory yet. Install it from GitHub or with BRAT. It needs Obsidian 1.6.2 or later, and the [verification record](docs/publishing.md#verification-record) lists tested versions.

### From the GitHub release

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/maxboettinger/periodic-header-callout/releases/latest).
2. Put the three files in `<vault>/.obsidian/plugins/periodic-header-callout/`. Create the folder if it does not exist.
3. Reload Obsidian and enable **Periodic Header Callout** under Settings → Community plugins. If Restricted mode is on, turn it off there first.

To update, replace the three files and reload the plugin.

### With BRAT

[BRAT](https://github.com/TfTHacker/obsidian42-brat) installs plugins from their GitHub releases. Run **BRAT: Plugins: Add a beta plugin for testing**, enter `maxboettinger/periodic-header-callout`, then enable the plugin if BRAT has not done so. BRAT 2.2.0 needs Obsidian 1.11.4 or later, so copy the files on older versions.

## Which note an arrow opens

| Callout | Meaning |
|---|---|
| `> [!periodic]` | The period is read from the note's title and folder. |
| `> [!periodic\|weekly]` | Pin a kind with `daily`, `weekly`, `monthly`, `quarterly`, `yearly` or a custom kind's pin. Only the first word after `\|` is read. |

- **Same period.** The target stays in the current note's folder. From `Journal/Work/2026-03-02`, Previous is `Journal/Work/2026-03-01`, even if `Journal` has a note of that name.
- **Date folders.** With a format such as `YYYY/MM/YYYY-MM-DD`, the journal folder stays and the date folders are recalculated. If the folders disagree with the file name, there are no arrows.
- **Another period.** A weekly pin in a daily note steps from the week containing that day. The target goes to the weekly folder, set or detected. Without one, it goes to Obsidian's default location for new notes.
- **Matching order.** The deepest matching folder wins. For a tie, the plugin compares the current and adjacent dates and both target paths. If they differ, pin a kind to resolve the ambiguity. If they agree, arrows and commands can open an existing target. Creating a missing target requires a pinned arrow when the tied kinds use different templates.
- **Warnings.** An unknown or disabled pin, an unusable format or an ambiguous match shows a warning inside the callout instead of arrows. A note that matches no period shows nothing.

Parsing is strict. `2026-02-30`, `2025-W53` and `2026-Q5` do not match. Neither does `2025/02/2026-03-04` with `YYYY/MM/YYYY-MM-DD`.

Use `gggg-[W]ww` for locale weeks or `GGGG-[W]WW` for ISO weeks starting on Monday. The week-year can differ from the calendar year in December and January. Avoid `YYYY-[W]ww` and `YYYY-[W]WW`.

## Settings

| Setting | Effect |
|---|---|
| Arrow style | Theme chevrons, or two emoji of your choice. |
| Create missing notes | On by default. When off, arrows open existing notes and show a notice for missing ones. |
| Use templates from other plugins | Off by default. See [Creating missing notes](#creating-missing-notes). |
| Run template commands directly | Off by default. Turn on only if Templater's new-file trigger is off. |

Each built-in kind has **Enabled**, **Folder**, **Format** and **Template** settings. You can use the detected folder, choose the vault root or enter a path. A blank folder in another plugin counts as unset.

Your values take precedence. For detection, the plugin reads enabled kinds in [Periodic Notes](https://github.com/liamcain/obsidian-periodic-notes) 0.0.17. If daily notes are unavailable there, it checks the core Daily notes plugin. The fallback formats are `YYYY-MM-DD`, `gggg-[W]ww`, `YYYY-MM`, `YYYY-[Q]Q` and `YYYY`.

For **Periodic Notes 1.0.0-beta.3**, enter the folder, format and any template manually. The plugin does not read beta calendar sets.

When sync changes settings on disk, the plugin reloads them and drops unsaved edits to existing settings. If `data.json` cannot be read, the plugin keeps its current settings, shows a notice and saves nothing until the file is repaired or deleted. If that happens when Obsidian starts, the plugin uses its defaults and creates no notes.

## Seasonal notes

Under **Custom kinds**, choose **Add custom kind**, fill in these fields and choose **Create kind**.

| Field | Value |
|---|---|
| Name | `Season` |
| Folder | Folder path, `Periodic/Seasons` |
| Format | `YY-{label} [Season]` |
| Unit / Step | Month / 3 |
| Anchor month | 12 |
| Labels | `Winter, Spring, Summer, Fall` |

In that folder, create a note named `26-Spring Season` containing `> [!periodic|season]`. Previous is `25-Winter Season` (December 2025 to February 2026), and the one before it is `25-Fall Season`. The year is the year the period starts in. In a season template, `{{title}}` gives the note's name, such as `26-Spring Season`. Two-digit years cover 1969 through 2068. Use `YYYY` for a wider range.

A named draft also saves when you close settings, unless its folder path, step or anchor month is invalid. The pin is fixed when you create the kind. Renaming keeps it. `{label}` works only with month-based kinds, and steps above 1 in other units have no fixed grid.

## Creating missing notes

The plugin creates missing folders and opens a new note in editing mode, just like following an unresolved link. It leaves the view mode for existing notes to Obsidian. The first available option determines the initial content.

1. The kind's **Template** setting.
2. The template set in Daily notes or Periodic Notes, only with **Use templates from other plugins** on.
3. Obsidian's default template when available and configured, otherwise an empty file. Templater folder templates can apply to the empty file.

For the first two options, use a vault path with or without `.md`. If the selected template is missing or unreadable, creation stops with a notice.

If tied kinds use different templates after applying these settings, use an arrow on a pinned callout such as `> [!periodic|daily]` to create the note. A path with or without `.md` counts as the same template. A kind that uses Obsidian's default creation behavior and a kind with a selected template count as different.

In these templates, `{{title}}` gives the file name without the extension. `{{date}}`, `{{date:FORMAT}}`, `{{yesterday}}`, `{{tomorrow}}` and offsets such as `{{date+1w:YYYY-MM-DD}}` use the period start. Offset units are `d`, `w`, `M`, `Q` and `y`. A lowercase `m` also means months. `{{time}}` and `{{time:FORMAT}}` use the current time. Weekday tokens and `{{time+1h}}` stay as text. Obsidian handles its own default template separately.

### Templater

With its default settings, this plugin leaves `<% %>` commands to the new-file trigger of [Templater](https://github.com/SilentVoid13/Templater). If the trigger is off, **Run template commands directly** can process commands in selected templates and Obsidian's default template. With both off, the commands stay as text.

Direct processing requires a [recognized Templater release](src/vault/templater.ts) and confirmation that the trigger is off on this device before and after creation. If the plugin cannot verify that, it skips the direct call and shows a notice for notes with commands. Live checks used Templater 2.27.0.

## Commands

**Open next periodic note** and **Open previous periodic note** act on the active note, with or without a callout. They ignore callout pins. While a side panel such as Search has the focus, they use the tab that shows the note. No hotkeys are set by default.

## Known limitations

- Mobile is untested. The plugin has not been tested on any iOS or Android device, although Obsidian allows installing it there.
- PDF export works. The exported page has no arrows.
- Obsidian cannot compare and write settings in one atomic operation. A synced edit that arrives between the plugin's last check and its write can be lost without a notice. The plugin warns about the conflicts it detects. If it cannot write the synced settings back, it keeps trying until Obsidian closes or the plugin is disabled.
- A file at the target path with different capitalization blocks creation. If another program writes the same new note at the same instant, Obsidian can overwrite that file or add a numbered copy. The plugin reports a numbered copy and leaves it in place.
- Templater 2.27.0 can give two different notes created in quick succession the second note's title. This also happens without this plugin. Wait for one note to finish before creating the next.
- Notes already open when you enable or reload the plugin get arrows after they re-render.
- Detection and direct Templater processing use undocumented APIs. If detection breaks, enter the values yourself.

## Styling

Your theme controls the callout background and border. The arrows use the theme's text colors and a lighter tint for missing notes. You can set `--phc-nav-rgb` to comma-separated RGB channels in a snippet to tint the arrow buttons yourself. Other overrides include `--phc-nav-size`, `--phc-nav-inset`, `--phc-icon-size` and `--callout-icon`. Missing targets carry `data-phc-exists="0"`. `prefers-reduced-motion` stops the arrow animation.

Print layouts hide the arrows and keep the calendar icon and callout warnings.

## Development

Use Node 22. Test in a separate vault, never one with notes you care about, because the arrows create files.

```sh
npm ci
npm run dev     # esbuild watch → main.js
npm test        # vitest
npm run lint    # eslint incl. eslint-plugin-obsidianmd
npm run build   # typecheck + production bundle
```

To try a build from source, run `npm run build`, replace the example vault path and copy the three files.

```sh
dir="/path/to/test-vault/.obsidian/plugins/periodic-header-callout"
mkdir -p "$dir" && cp main.js manifest.json styles.css "$dir/"
```

For continuous work, symlink the repository to that plugin folder instead and use the [Hot Reload](https://github.com/pjeby/hot-reload) plugin or `obsidian plugin:reload id=periodic-header-callout` (Obsidian CLI). See [docs/publishing.md](docs/publishing.md) for releasing.

## License

MIT
