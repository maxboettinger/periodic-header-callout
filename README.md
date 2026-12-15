<p align="center">
  <img src="docs/img/logo.svg" width="116" alt="">
</p>

<h1 align="center">Periodic Header Callout</h1>

<p align="center">Add previous and next arrows to your daily, weekly and other periodic notes in Obsidian.</p>

<p align="center">
  <img src="docs/img/hero.png" width="540" alt="May 31 in Obsidian. Previous and Next surround links to Week 22 and May 2026. Next is dimmed.">
</p>

## Quick start

[Install the plugin](#installation), then add this line to `2026-05-31.md` or your daily note template.

```markdown
> [!periodic]
```

Open the note in Reading view or Live Preview. The arrows move one calendar period at a time. On May 31, **Next** opens June 1, even if your next entry is June 3.

> [!NOTE]
> Clicking a dimmed arrow creates the missing note without asking. To prevent this, turn off **Create missing notes** in the plugin settings.

The plugin leaves your Markdown untouched. Here's the callout from the screenshot.

```markdown
> [!periodic] Sunday · [[2026-W22|Week 22]] · [[2026-05|May 2026]]
```

## Installation

Requires Obsidian 1.6.2 or later. Mobile is untested.

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/maxboettinger/periodic-header-callout/releases/latest).
2. Create `.obsidian/plugins/periodic-header-callout/` inside your vault and put the three files there.
3. Restart Obsidian. In **Settings → Community plugins**, turn off Restricted mode if needed and enable **Periodic Header Callout**.

With [BRAT](https://github.com/TfTHacker/obsidian42-brat), add `maxboettinger/periodic-header-callout` as a beta plugin and enable it. BRAT 2.2.0 requires Obsidian 1.11.4 or later.

## Documentation

[Navigation](docs/guide.md#navigation) · [Note names and folders](docs/guide.md#note-names-and-folders) · [Templates](docs/guide.md#templates) · [Custom periods](docs/guide.md#custom-periods) · [Troubleshooting](docs/guide.md#troubleshooting)

[Sample vault](docs/demo/vault) · [Development](docs/guide.md#development) · [MIT license](LICENSE)
