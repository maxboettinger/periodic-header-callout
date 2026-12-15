# Publishing

Release in this order.

1. Publish a GitHub release.
2. Install that release on a desktop.
3. For the first release only, submit the plugin to the Obsidian community directory.

## 1. Preflight

If `manifest.json`, `package.json`, `package-lock.json` and `versions.json` already agree on the intended release, skip the version bump.

For a new version, update `minAppVersion` in `manifest.json` if needed, then run `npm version <x.y.z> --no-git-tag-version` on a branch. Without that flag npm creates a `v` tag, which the release workflow rejects. Commit the four files and merge the branch into `main`.

The workflow checks the version files, tests, build, lint and release assets. It does not check which commit you tag, so look at it before you tag.

```sh
git fetch origin
commit=$(git rev-parse origin/main)
git log -1 --format='%H %s' "$commit"
git show "$commit:manifest.json"
```

The commit must be the one you mean to release, and the manifest must show the intended version. The next step tags this commit even if `main` moves in the meantime.

## 2. GitHub release

Create the tag on that commit and push it. Use the same shell, or set `commit` to the full SHA from the preflight. The tag is the bare version, without a `v`.

```sh
tag=$(git show "$commit:manifest.json" | node -p "JSON.parse(require('fs').readFileSync(0, 'utf8')).version")
git tag "$tag" "$commit" && git push origin "refs/tags/$tag"
```

The tag starts `.github/workflows/release.yml`. It creates a draft release with `main.js`, `manifest.json` and `styles.css` as individual assets and attests them. If the run fails, fix the cause on `main`. Then delete the tag with `git push origin ":refs/tags/$tag"` and `git tag -d "$tag"`, and start again at the preflight.

Check that the draft has all three assets, write release notes and publish it. To check the attestation, download the assets into an empty folder and run this for each file.

```sh
gh attestation verify main.js --repo maxboettinger/periodic-header-callout
```

## 3. Install from GitHub

Install the published release in a test vault on a desktop. Either copy the three assets into `<vault>/.obsidian/plugins/periodic-header-callout/`, or add the repository in the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin. BRAT 2.2.0 needs Obsidian 1.11.4, so copy the files for a test on 1.6.2. Record the results [below](#results-still-being-collected) before you submit.

Mobile is unverified. The plugin has not been tested on any iOS or Android device, and 1.0.0 ships without that test.

## 4. Submit to the community directory

The directory reads `manifest.json` at the HEAD of `main`. Check the id `periodic-header-callout`, the version, the description, `minAppVersion` 1.6.2 and `isDesktopOnly` false. The id and name must not contain "obsidian".

Check the MIT license, the README, sentence case in the UI and the absence of default hotkeys. Check that the plugin creates DOM nodes safely and removes its listeners on unload. Read the current [submission instructions](https://docs.obsidian.md/plugins/releasing/submit-plugin), then submit.

1. Sign in at [community.obsidian.md](https://community.obsidian.md) with an Obsidian account.
2. On your profile, under **GitHub**, select **Connect**.
3. Under **Plugins**, select **New plugin**.
4. Enter the repository URL and choose the owner.
5. Agree to the developer policies, confirm that you will keep supporting the plugin and select **Submit**.

The automated review scans the manifest, the release assets and the source code, and verifies the build. The plugin cannot be installed from Obsidian while the review reports errors. Warnings do not block it. A fix needs a new release with a higher version.

### Review branch

An entry's [management page](https://docs.obsidian.md/community-directory/manage-entry) has **Review branch**, which scans a branch, tag or commit without a release. It needs an entry, so use it after the first submission and before you tag later versions.

`package.json` does not list `moment`, which the scan may reject under the rule `depend/ban-dependencies`. The plugin imports `moment` from `obsidian` and bundles no copy. Tests use the copy that the `obsidian` package depends on, so they run against Obsidian's version.

## Verification record

Recorded 2026-12-14 for 1.0.0, before the release.

**Automated.** On Node 22.24.0, `npm ci && npm test && npm run build && npm run lint` passed with 489 tests in 14 files, a typecheck, production bundle and lint. The Linux build and a clean macOS build of the release files from `b5606cc` produced identical assets. The SHA-256 of `main.js` was `325ccf2f827f69e3a4846853045ff9010488a6be3040e0803669b6e61f268d9a`.

**Settings recovery (#7).** A settings tab test reproduced a lost deletion on `9b998fe`. A write failed and the plugin could not read the file back. The next callback saw the original contents, but the last read before retrying failed. When the file was then deleted, the plugin recreated it with the stale edit.

On `b5606cc`, 14 settings checks passed on each of Obsidian 1.15.1 and 1.6.2 in disposable macOS vaults. The plugin left deleted and changed files alone. An explicit save recreated a missing file. When the original contents returned after repeated read failures, the plugin saved the edit once and loaded it on re-enable. New typing kept its save delay, a newer submission replaced the failed one and disabling the plugin during a read stopped the retry.

The checks used real files with Obsidian Sync off. They injected failed writes and unreadable reads and controlled callback timing. One check used Obsidian's own filesystem callback during a delayed save. The external edit survived.

DOM tests checked that insertion listeners stop once the icon is ready, when the callout loses its controls and on unload, even for detached sections.

**Earlier preflight check.** The preflight and tag commands ran in `sh` and `zsh` against a local remote whose `main` moved in between. The tag landed on the commit that was checked.

**Earlier live checks.** The results below predate the changes to write recovery, typing delay and insertion listener cleanup in `122cf78` and the subsequent retry fix. Tests used the three built files in isolated, unsynced macOS vaults on Obsidian 1.15.1 and 1.6.2, in Reading view and Live Preview unless a row says otherwise.

The numbered rows except #5 ran before the fixes for failed saves, side panel commands and icons on enable. The five unnumbered rows checked those fixes. The embedded callout check (#5) also ran after them.

| Check | Obsidian | Observed |
|---|---|---|
| PDF export (#4) | 1.15.1 | Obsidian's own export of three files left out the arrows and their padding. The calendar icon and the warning for an invalid pin printed. No text was clipped. |
| Embedded callouts (#5) | 1.15.1, 1.6.2 | The arrow of an embedded note opened the next note in its own journal. After a rename of the embedded note it created the missing next note there. The host's journal stayed unchanged. |
| Tab choice during slow creation (#6) | 1.15.1 | The target opened in the tab of the click, also after a switch to another tab. A tab that was closed, pinned or navigated away in the meantime gave a new tab. Splits, pop-outs and modifier clicks matched the README. |
| Synced settings (#7) | 1.15.1 | Another process changed `data.json` while the tab was idle, while typing waited to be saved and during a save. The external values stayed each time. |
| Tied kinds with different templates (#11) | 1.15.1, 1.6.2 | Unpinned arrows and commands created nothing and named both kinds. Pinned callouts used their own template. Existing notes opened. |
| Callout icon (#12) | 1.15.1, 1.6.2 | The calendar replaced a theme's SVG or named icon, and a snippet's own icon for periodic callouts won. Disabling the plugin brought the original icon back. |
| Failed save | 1.15.1, 1.6.2 | With `data.json` read-only, a notice appeared and the edit stayed in the tab. The next edit after the file was writable saved both, without a conflict notice. |
| Unreadable `data.json` | 1.15.1, 1.6.2 | With broken JSON or no read permission, at startup and during a session, one notice appeared, the file stayed untouched and the plugin kept its settings. At startup it created no notes. A repaired file applied without a restart. A fresh install worked as before. |
| Conflict notices | 1.15.1, 1.6.2 | A touch or an identical rewrite after a save showed none. A change during a delayed save kept the external values and showed one. When writing them back failed, the plugin did it once the file was writable. |
| Command from a side panel | 1.15.1, 1.6.2 | With Search, Outline or the file explorer focused, the target opened in the note's tab. |
| Icon after enabling | 1.15.1, 1.6.2 | The calendar was right in 25 of 25 cycles per view, with and without an SVG snippet. Live Preview and 1.6.2 show arrows only after the note is reopened, so those cycles reopened it. |

Earlier checks on 1.6.2, 1.15.1 and 1.16.1 Insiders combine several implementation revisions. They used Periodic Notes 0.0.17 and Templater 2.27.0. Coverage varies by version and view.

| Area | Observed |
|---|---|
| Folders | Missing previous day created in the note's own folder, parent copy untouched. Month and year date folders crossed both ways. A folder that disagreed with the file name gave no arrows. |
| Pins | Weekly pin from a daily note followed the new-note location setting. Disabled and misspelled pins showed a warning and changed no Markdown. |
| Creation | Creation off left files absent. Missing template stopped creation. Detected templates ignored until opted in. Double click created one file. Case-only conflict refused. 1.16.1 applied its default template. |
| Templater | One run with the trigger on. Trigger off: literal text without opt-in, one run with it. Absent: literal. From Reading view on 1.15.1 and 1.16.1, a new note opened in editing mode. Its folder template survived reopening and a disk read. On 1.16.1 a nonempty native default stayed intact. |
| Settings | Typed values persisted. Custom kind add, rename, disable and delete updated an open callout. Week stepping reversed correctly around 2025-12-28 in `en` and `de`. |
| Windows and stale arrows | Existing pop-outs worked after disable and enable. Old arrow copies wrote nothing after settings changes or path reuse. Folder and file renames followed. |
| Display | Mouse and Enter. Default theme and Minimal 9.1.4. Arrow hit target 44 px wide. Edge links reachable. Emulated reduced motion stopped transitions. Right-to-left kept Previous on the left. |

**Limitations.**

- Obsidian cannot check and write settings in one atomic operation. In 60 runs with an earlier plugin build on Obsidian 1.15.1, another process wrote `data.json` 0 to 60 ms after a click on a switch. One external change was lost without a notice.
- Creating two different notes in quick succession made Templater 2.27.0 use the second title in both, also without this plugin.
- Obsidian can create a numbered copy if another writer takes the path during creation.
- Only Templater 2.27.0 ran live. Unit tests cover the version check and rejection of unknown versions.
- The Periodic Notes 1.0.0-beta.3 build reported version 0.0.17. Manual settings worked.

### Results still being collected

Replace each "Pending" with the date, the Obsidian version and what you observed.

| Check | Result |
|---|---|
| Release assets downloaded from GitHub, clean vault, Obsidian 1.6.2 | Pending |
| Release assets downloaded from GitHub, clean vault, current Obsidian version | Pending |
