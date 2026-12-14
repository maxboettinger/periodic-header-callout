import { debounce, FileView, Notice, Plugin, View, type PaneType, type TFile, type WorkspaceLeaf } from 'obsidian';
import { resolveStep, type StepResult, type StepTarget } from './period/resolve';
import type { PeriodKind } from './period/types';
import { applyBodyState, clearBodyState } from './render/bodyState';
import { handleNavClick, type NavTarget } from './render/click';
import { cleanupAll, periodicPostProcessor, refreshCallouts, syncIcons, updateSources, type NavDeps } from './render/enhance';
import { effectiveKinds, normalizeSettings, type Settings } from './settings/model';
import { SettingsStore, UNVERIFIED } from './settings/store';
import { PeriodicSettingTab } from './settings/tab';
import { detectBuiltin } from './vault/detect';
import { openTarget, type NavigationOrigin } from './vault/notes';

function captureOrigin(view: View): NavigationOrigin {
  return { leaf: view.leaf, file: view instanceof FileView ? view.file : null };
}

export default class PeriodicHeaderCalloutPlugin extends Plugin {
  /** The live settings. The tab edits this object in place. */
  settings: Settings = normalizeSettings(UNVERIFIED);
  private readonly store = new SettingsStore({
    live: () => this.settings,
    load: () => this.loadData(),
    save: (data) => this.saveData(data),
    replaced: () => {
      this.settingTab?.cancelPendingSave();
      this.refresh(this.settings);
      this.settingTab?.redisplay();
    },
    notify: (message) => { new Notice(`Periodic header callout: ${message}`); },
  });
  /** Every window document the plugin has hooked (main + pop-outs), with the observer of its stylesheets. */
  private readonly docs = new Map<Document, MutationObserver>();
  /** A detached Live Preview clone can outlive the file at its source path. */
  private readonly sourceIds = new WeakMap<TFile, string>();
  private settingTab: PeriodicSettingTab | null = null;

  get saved(): Settings {
    return this.store.saved;
  }

  get reloading(): boolean {
    return this.store.reloading;
  }

  async onload(): Promise<void> {
    await this.store.load();
    this.settingTab = new PeriodicSettingTab(this);
    this.addSettingTab(this.settingTab);

    this.registerMarkdownPostProcessor((el, ctx) => periodicPostProcessor(el, ctx, this.deps));

    const { workspace, vault } = this.app;
    this.attachWindow(document);
    this.registerEvent(workspace.on('window-open', (win) => this.attachWindow(win.doc)));
    this.registerEvent(workspace.on('window-close', (win) => this.detachWindow(win.doc)));
    // Re-enabling the plugin does not fire window-open for existing pop-outs.
    if (workspace.layoutReady) workspace.iterateAllLeaves((leaf) => this.attachWindow(leaf.getContainer().doc));

    // Apply each source change in order. Only the more expensive target checks can be batched.
    const refresh = debounce(() => this.refresh(), 100, true);
    this.registerEvent(vault.on('create', refresh));
    this.registerEvent(vault.on('delete', (file) => {
      for (const doc of this.docs.keys()) updateSources(doc, file.path);
      refresh();
    }));
    this.registerEvent(vault.on('rename', (file, oldPath) => {
      for (const doc of this.docs.keys()) updateSources(doc, oldPath, file.path);
      refresh();
    }));

    this.register(() => {
      refresh.cancel();
      this.store.unload();
      for (const doc of this.docs.keys()) this.detachWindow(doc);
    });

    this.addCommand({
      id: 'open-next-periodic-note',
      name: 'Open next periodic note',
      checkCallback: (checking) => this.stepFromActive(1, checking),
    });
    this.addCommand({
      id: 'open-previous-periodic-note',
      name: 'Open previous periodic note',
      checkCallback: (checking) => this.stepFromActive(-1, checking),
    });
  }

  /** Configured kinds with detected values merged in; recomputed per call so other plugins' changes apply live. */
  effectiveKinds(): PeriodKind[] {
    return effectiveKinds(this.settings, (id) => detectBuiltin(this.app, id));
  }

  defaultBase(sourcePath: string): string {
    const folder = this.app.fileManager.getNewFileParent(sourcePath, 'note.md');
    return folder.path === '/' ? '' : folder.path;
  }

  resolveNavigation(sourcePath: string, pin: string | undefined, direction: -1 | 1): StepResult {
    return resolveStep(sourcePath, pin, direction, this.effectiveKinds(), this.defaultBase(sourcePath));
  }

  private async openNote(target: StepTarget, newLeaf: PaneType | boolean, origin?: NavigationOrigin): Promise<void> {
    const { createMissing, runTemplaterDirect } = this.settings;
    await openTarget(this.app, { target, newLeaf, origin, createMissing, runTemplaterDirect });
  }

  private stepFromActive(direction: -1 | 1, checking: boolean): boolean {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md' || !this.deps.exists(file.path)) return false;
    const target = this.resolveNavigation(file.path, undefined, direction);
    if (target.status === 'ambiguous') {
      if (!checking) new Notice('This note matches more than one period. Give those periods different folders or formats in the plugin settings.');
      return true;
    }
    if (target.status !== 'target') return false;
    if (!checking) {
      const origin = this.commandOrigin(file);
      void this.openNote(target, origin ? false : 'tab', origin);
    }
    return true;
  }

  /**
   * The tab a command started from. A note stays the active file while a side panel such as Search
   * or Outline has the focus, so look for the tab in the main area or a pop-out that shows it.
   */
  private commandOrigin(file: TFile): NavigationOrigin | undefined {
    const { workspace } = this.app;
    const view = workspace.getActiveViewOfType(View);
    if (view instanceof FileView && view.navigation) return captureOrigin(view);
    const shows = (leaf: WorkspaceLeaf | null) => leaf?.view instanceof FileView && leaf.view.file === file;
    let leaf = workspace.getMostRecentLeaf();
    if (!shows(leaf)) {
      leaf = null;
      workspace.iterateAllLeaves((candidate) => {
        const root = candidate.getRoot();
        if (!leaf && root !== workspace.leftSplit && root !== workspace.rightSplit && shows(candidate)) leaf = candidate;
      });
    }
    return leaf ? { leaf, file } : undefined;
  }

  private readonly deps: NavDeps = {
    kinds: () => this.effectiveKinds(),
    sourceId: (path) => {
      const file = this.app.vault.getFileByPath(path);
      if (!file || file.path !== path) return null;
      const known = this.sourceIds.get(file);
      if (known) return known;
      const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
      this.sourceIds.set(file, id);
      return id;
    },
    exists: (path) => this.app.vault.getFileByPath(path)?.path === path,
    defaultBase: (sourcePath) => this.defaultBase(sourcePath),
    createMissing: () => this.settings.createMissing,
  };

  private refresh(settings?: Settings): void {
    for (const doc of this.docs.keys()) {
      if (settings) applyBodyState(doc.body, settings);
      refreshCallouts(doc, this.deps);
    }
  }

  private readonly onClick = (evt: MouseEvent): void => {
    handleNavClick(evt, (target, sourceId, button) => {
      if (this.deps.sourceId(target.sourcePath) !== sourceId) return this.rejectArrow();
      let origin: NavigationOrigin | undefined;
      this.app.workspace.iterateAllLeaves((leaf) => {
        if (leaf.view.containerEl.contains(button)) origin = captureOrigin(leaf.view);
      });
      void this.navigate(target, origin);
    });
  };

  private attachWindow(doc: Document): void {
    if (this.docs.has(doc)) return;
    // Obsidian inserts the plugin's stylesheet after onload, and copies it to pop-outs later still.
    const stylesheets = new MutationObserver(() => syncIcons(doc));
    stylesheets.observe(doc.head, { childList: true });
    this.docs.set(doc, stylesheets);
    applyBodyState(doc.body, this.settings);
    // Capture before the callout fold toggle and the editor's cursor placement.
    doc.addEventListener('click', this.onClick, true);
  }

  private detachWindow(doc: Document): void {
    const stylesheets = this.docs.get(doc);
    if (!stylesheets) return;
    stylesheets.disconnect();
    this.docs.delete(doc);
    doc.removeEventListener('click', this.onClick, true);
    // MarkdownRenderChild unloads on DOM detachment only.
    cleanupAll(doc);
    clearBodyState(doc.body);
  }

  private async navigate(arrow: NavTarget, origin?: NavigationOrigin): Promise<void> {
    const { sourcePath, pin, direction } = arrow;
    if (this.deps.exists(sourcePath)) {
      const target = this.resolveNavigation(sourcePath, pin, direction);
      if (target.status === 'target' && target.kind.id === arrow.kindId && target.path === arrow.path
        && target.start.format('YYYY-MM-DD') === arrow.start) {
        await this.openNote(target, arrow.newLeaf, origin);
        return;
      }
    }
    this.rejectArrow();
  }

  private rejectArrow(): void {
    this.refresh();
    new Notice('Periodic header callout: this arrow is out of date. Nothing was opened.');
  }

  /** Show the current settings at once and queue a save. Rejects when they did not reach `data.json`. */
  saveSettings(): Promise<void> {
    this.refresh(normalizeSettings(this.settings));
    return this.store.save();
  }

  onExternalSettingsChange(): Promise<void> {
    return this.store.externalChange();
  }
}
