# Periodic Header Callout guide

[Installation and quick start](../README.md) · [Templates](#templates) · [Troubleshooting](#troubleshooting) · [Development](#development)

## Navigation

To try the example, copy the [sample journal](demo/vault) and open the copy as a vault. [Install and enable the plugin](../README.md#installation) in that vault. Under **Settings → Periodic Header Callout**, set **Daily notes → Template** to `Templates/Daily.md` and **Weekly notes → Format** to `GGGG-[W]WW`.

Open `2026-05-31.md`. **Next** is dimmed because June 1 has no entry yet. Click it to create `2026-06-01.md` in the same folder. The [daily template](demo/vault/Templates/Daily.md) fills in Monday's links and checklist. Click **Previous** to return to Sunday.

<p>
  <img src="img/navigation.png" width="540" alt="The new June 1 note has links to Week 23 and June 2026, plus three unchecked survey tasks.">
</p>

A click opens the target in the same tab. Hold Cmd on macOS or Ctrl on Windows and Linux to open a new tab. Obsidian also opens a new tab if the original tab is pinned, closes or changes notes before the target is ready.

### Keyboard shortcuts

Assign hotkeys to **Open previous periodic note** and **Open next periodic note** under **Settings → Hotkeys**. Neither command has a default shortcut. Both use the active note, even when a sidebar has focus. They work without a callout and ignore any period you pin in one.

### Choose a different period

In a daily note, use this callout to step to the week before or after the one containing that day.

```markdown
> [!periodic|weekly]
```

The first word after `|` selects the period. Use `daily`, `weekly`, `monthly`, `quarterly`, `yearly` or the pin for a [custom period](#custom-periods). Each callout can have its own pin.

## Note names and folders

Open **Settings → Periodic Header Callout**. Each period has an **Enabled** switch and its own **Folder**, **Format** and **Template**.

Your settings take priority. The plugin looks up missing formats and folders in [Periodic Notes](https://github.com/liamcain/obsidian-periodic-notes) 0.0.17. If daily notes are disabled or unavailable there, it checks Obsidian's Daily notes plugin. With Periodic Notes 1.0.0-beta.3, enter the values yourself. The plugin cannot read beta calendar sets.

| Period | Default format | Example |
| --- | --- | --- |
| Daily | `YYYY-MM-DD` | `2026-03-02` |
| Weekly | `gggg-[W]ww` | `2026-W10` |
| Monthly | `YYYY-MM` | `2026-03` |
| Quarterly | `YYYY-[Q]Q` | `2026-Q1` |
| Yearly | `YYYY` | `2026` |

The default weekly format follows your locale. For ISO weeks starting on Monday, use `GGGG-[W]WW` as in the sample journal. Pair `gggg` with `ww` and `GGGG` with `WW`. The calendar year `YYYY` can give the wrong year near January 1.

### Where notes open

- **Same period.** The arrows stay in the current folder. In `Journal/Work/2026-03-02.md`, **Previous** targets `Journal/Work/2026-03-01.md`, even if a copy exists in `Journal`.
- **Date folders.** With `YYYY/MM/YYYY-MM-DD`, **Next** in `Journal/2026/03/2026-03-31.md` opens `Journal/2026/04/2026-04-01.md`.
- **Different period.** A weekly pin in a daily note uses the weekly folder. Choose a folder path, the vault root or the detected folder. If no plugin supplies a folder, Obsidian's default location for new notes applies. A blank folder in another plugin counts as unset.

## Templates

By default, clicking a dimmed arrow or running a command creates the missing note and any missing folders. The new note opens in editing mode. Turn off **Create missing notes** to show a notice instead.

<p>
  <img src="img/settings.png" width="659" alt="The Arrows and Templates settings with note creation on and both template options off.">
</p>

To give every new daily note its own arrows, create a template with the following content and enter its vault path under **Daily notes → Template**.

```markdown
> [!periodic] [[{{date:YYYY-MM}}]]

## Plan

- [ ]
```

For June 1, 2026, the link points to `[[2026-06]]`, even if you create the note months later.

### Which template applies

1. The period's **Template** takes priority. The path can include or omit `.md`.
2. Turn on **Use templates from other plugins** to fall back to a template in Daily notes or Periodic Notes. This setting defaults to off.
3. Otherwise, Obsidian uses its default template if available and configured. If it creates an empty file, a Templater folder template can apply.

If the plugin cannot read a selected template, it stops and shows a notice.

### Template variables

The first two options support these variables. Obsidian processes its own default template separately.

| Variable | Value |
| --- | --- |
| `{{title}}` | File name without `.md` |
| `{{date}}`, `{{date:FORMAT}}` | Start of the target period |
| `{{yesterday}}`, `{{tomorrow}}` | Day before or after the period starts |
| `{{date+1w:YYYY-MM-DD}}` | One week after the period starts |
| `{{time}}`, `{{time:FORMAT}}` | Current time |

Offsets accept `d` for days, `w` for weeks, `M` or `m` for months, `Q` for quarters and `y` for years. Weekday tokens and `{{time+1h}}` stay as text.

### Templater

By default, [Templater](https://github.com/SilentVoid13/Templater) runs `<% %>` commands through its new-file trigger. If you have disabled that trigger, you can turn on **Run template commands directly** for selected templates and Obsidian's default template. With both switches off, the commands stay as text.

The plugin checks for a [supported Templater version](../src/vault/templater.ts) and verifies that the trigger is off on this device before and after creation. If either check fails, the plugin skips direct processing and warns about unprocessed commands.

## Custom periods

To navigate by season, choose **Add custom kind** under **Custom kinds**. Enter these values and choose **Create kind**.

| Field | Value |
| --- | --- |
| Name | `Season` |
| Folder | Folder path, `Periodic/Seasons` |
| Format | `YY-{label} [Season]` |
| Unit | Month |
| Step | `3` |
| Anchor month | `12` |
| Labels | `Winter, Spring, Summer, Fall` |

Create `26-Spring Season.md` in that folder and add the following line.

```markdown
> [!periodic|season]
```

**Previous** opens `25-Winter Season` because winter starts in December 2025. Another click opens `25-Fall Season`. The two-digit year covers 1969 through 2068. Use `YYYY` for a wider range.

Renaming a kind keeps its original pin. Closing settings saves a named draft unless its folder path, step or anchor month is invalid. Only month-based kinds support `{label}`. For other units, a step greater than one counts relative to the current note.

## Troubleshooting

### No arrows appear

Reopen the note after enabling or reloading the plugin. Check that the period is enabled and the file name matches its format exactly. Invalid dates such as `2026-02-30` and date folders that disagree with the file name produce no arrows.

### The callout shows a warning

Check the pin for a typo or a disabled period. Check that the format can distinguish adjacent dates.

If several periods match, the deepest matching folder wins. For a tie, the plugin compares the current and adjacent dates and both target paths. Pin a period if the results differ. If only the templates differ, you can open existing notes, but you need a pinned callout to create one.

### Settings changed after sync

The plugin reloads synced settings and discards unsaved edits to existing settings. If it cannot read `data.json`, it keeps the current settings and pauses saves until the file is readable again. At startup, an unreadable file means the plugin uses defaults and disables note creation.

### Known limitations

- Mobile remains untested. See the [desktop verification record](publishing.md#verification-record) for tested versions.
- Obsidian can lose a synced edit between reading and writing settings. The plugin warns about conflicts it detects and retries failed writes of synced settings until it succeeds or the plugin shuts down.
- A file that differs only in capitalization blocks creation. If another app writes the same path at the same time, Obsidian can overwrite it or create a numbered copy. The plugin reports the copy and keeps it.
- Templater 2.27.0 can use the second note's title for both notes if you create two in quick succession. Wait for the first to finish.
- Settings detection and direct Templater processing use undocumented APIs. If detection stops working, enter the settings manually.

## Appearance

Choose theme icons or two emoji under **Arrow style**. Your theme controls the background and border. For a CSS snippet, set `--phc-nav-rgb` to comma-separated RGB channels. Use `--phc-nav-size`, `--phc-nav-inset`, `--phc-icon-size` and `--callout-icon` to adjust the controls. Dimmed arrows have `data-phc-exists="0"`.

Reduced motion stops the arrow animation. Print and PDF exports keep the calendar icon and warnings but hide the arrows.

## Development

Use Node.js 22 and a separate test vault. The arrows can create files.

```sh
npm ci
npm test
npm run lint
npm run build
```

Copy `main.js`, `manifest.json` and `styles.css` into `.obsidian/plugins/periodic-header-callout/` inside the test vault. Enable the plugin in **Settings → Community plugins**. To update a manual installation, replace the same three files and reload the plugin.

For live development, symlink the repository to that plugin folder, run `npm run dev` and use [Hot Reload](https://github.com/pjeby/hot-reload). See [Publishing](publishing.md) for the release checklist.

### Regenerate the screenshots

The capture script requires Node.js 22.12 or later. We tested it on macOS with Node.js 22.24.0 and Obsidian 1.15.1. From the repository root, install the demo dependencies once.

```sh
npm ci --ignore-scripts --prefix docs/demo
```

To refresh all three images, run the capture command.

```sh
npm run capture --prefix docs/demo
```

The [capture script](demo/capture.mjs) downloads Obsidian 1.15.1 on its first run. It installs a build of this checkout in a temporary copy of the journal with a separate Obsidian profile. It opens May 31, clicks **Next** to create June 1 from the template, then opens the plugin settings.

The script replaces `hero.png`, `navigation.png` and `settings.png` in [the image folder](img). It closes the demo and removes the temporary profile and vault. Keep June 1 out of the sample journal so the demo can create it.
