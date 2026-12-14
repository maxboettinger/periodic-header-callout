import { debounce, Notice, PluginSettingTab, Setting } from 'obsidian';
import type PeriodicHeaderCalloutPlugin from '../main';
import { validateKind } from '../period/math';
import { BUILTIN_DEFAULTS, BUILTIN_IDS, LABEL_TOKEN, type BuiltinId, type PeriodKind, type Unit } from '../period/types';
import { detectBuiltin } from '../vault/detect';
import { allocateCustomId, customKinds, newCustomKind, UNITS, type CustomKindSettings, type FolderMode, type Settings } from './model';

const UNIT_LABELS: Record<Unit, string> = { day: 'Day', week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year' };
/** Typing saves once the user pauses; switches, dropdowns and buttons save at once. */
const TYPING_SAVE_DELAY_MS = 500;

type Check = () => string | null;
type FolderFields = { folder: string; folderMode: FolderMode };

/** Where a section's edits go. `get` reads the live object at event time, never a captured one. */
interface Target<T> {
  get: () => T | undefined;
  /** The last saved value; for the draft, a blank kind. Invalid input falls back to it. */
  saved: () => T | undefined;
  /** False for the custom-kind draft, which lives only in the tab. */
  persist: boolean;
}

const nonblank = (text: string): string | null => (text.trim() ? text : null);
const wholeNumber = (min: number, max = Number.MAX_SAFE_INTEGER) => (text: string): number | null => {
  const n = Number(text);
  return text.trim() && Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
};

/** One kind's validation line: the first failing check, refreshed after each edit. */
class Problems {
  private readonly checks: Check[] = [];
  private el: HTMLElement | null = null;
  add(check: Check): void { this.checks.push(check); }
  mount(parent: HTMLElement): void {
    this.el = parent.createDiv({ cls: 'phc-validation' });
    this.refresh();
  }
  refresh(): void {
    if (!this.el) return;
    let message: string | null = null;
    for (const check of this.checks) {
      message = check();
      if (message) break;
    }
    this.el.setText(message ?? '');
    this.el.toggleClass('is-hidden', !message);
  }
}

/**
 * Imperative tab: the custom-kind list and detection-driven placeholders are dynamic, which
 * the declarative `getSettingDefinitions()` (Obsidian 1.13+) cannot express.
 *
 * Edits write into `plugin.settings` as it is when the event fires, so a save or a reload
 * that replaces objects cannot strand later edits. Opening the tab never saves.
 */
export class PeriodicSettingTab extends PluginSettingTab {
  /** A new custom kind until its name is confirmed: not saved, not used for navigation. */
  private draft: CustomKindSettings | null = null;
  /** Rejected text survives redraws with its row. Reloaded settings get new rows. */
  private readonly rejected = new WeakMap<object, Map<PropertyKey, string>>();
  private shown = false;
  private readonly saveSoon = debounce(() => { void this.save(); }, TYPING_SAVE_DELAY_MS, true);

  constructor(private readonly plugin: PeriodicHeaderCalloutPlugin) {
    super(plugin.app, plugin);
  }

  private get settings(): Settings {
    return this.plugin.settings;
  }

  display(): void {
    this.shown = true;
    const { containerEl } = this;
    containerEl.empty();
    this.renderArrows(containerEl);
    this.renderTemplates(containerEl);
    for (const id of BUILTIN_IDS) this.renderBuiltin(containerEl, id);
    this.renderCustom(containerEl);
  }

  /** Closing uses the same checks as Create and writes any pending typing. */
  hide(): void {
    this.shown = false;
    this.confirmDraft();
    this.saveSoon.run();
    super.hide();
  }

  /** Before settings are reloaded from disk: the pending typing belongs to the replaced object. */
  cancelPendingSave(): void {
    this.saveSoon.cancel();
  }

  /** After settings were reloaded from disk: redraw an open tab from the new values. */
  redisplay(): void {
    if (this.shown) this.display();
  }

  /** Save the whole current settings now, including pending typing. A failure is shown, and the next edit saves again. */
  private save(): Promise<void> {
    this.saveSoon.cancel();
    return this.plugin.saveSettings().catch((err: unknown) => {
      const reason = err instanceof Error ? err.message : String(err);
      new Notice(`Periodic header callout: settings could not be saved (${reason}). The next change tries again.`);
    });
  }

  private commit<T>(target: Target<T>, edit: (value: T) => void, now: boolean, after?: () => void): void {
    const value = target.get();
    if (value === undefined) return;
    edit(value);
    if (target.persist) {
      if (now) void this.save();
      else this.saveSoon();
    }
    after?.();
  }

  private rejectedFields(row: object): Map<PropertyKey, string> {
    let fields = this.rejected.get(row);
    if (!fields) {
      fields = new Map();
      this.rejected.set(row, fields);
    }
    return fields;
  }

  /**
   * A text field whose invalid input (`parse` returns null) never reaches the settings. Earlier
   * keystrokes may already have replaced the value, so invalid input puts the saved one back.
   * That needs no save of its own: a value that differs from the saved one has a save pending.
   * Returns whether the field is invalid now.
   */
  private addGuardedText<T extends object, K extends keyof T>(
    setting: Setting,
    target: Target<T>,
    key: K,
    parse: (text: string) => T[K] | null,
    refresh: () => void,
    setup: (inputEl: HTMLInputElement) => void,
    write: (row: T, value: T[K], saved?: T) => void = (row, value) => { row[key] = value; },
  ): () => boolean {
    const current = target.get();
    if (!current) return () => false;
    const rejected = this.rejectedFields(current);
    const initial = rejected.get(key) ?? String(current[key]);
    if (parse(initial) === null) rejected.set(key, initial);
    setting.addText((t) => {
      setup(t.inputEl);
      t.setValue(initial).onChange((text) => {
        const value = parse(text);
        if (value !== null) {
          rejected.delete(key);
          this.commit(target, (row) => write(row, value), false, refresh);
          return;
        }
        rejected.set(key, text);
        const live = target.get();
        const saved = target.saved();
        if (live && saved) write(live, saved[key], saved);
        refresh();
      });
    });
    return () => rejected.has(key);
  }

  private renderArrows(el: HTMLElement): void {
    const s = this.settings;
    const root: Target<Settings> = { get: () => this.settings, saved: () => this.plugin.saved, persist: true };
    new Setting(el).setName('Arrows').setHeading();
    new Setting(el)
      .setName('Arrow style')
      .setDesc('Theme icons follow the callout color; emoji arrows use the two characters below.')
      .addDropdown((d) =>
        d.addOptions({ icon: 'Icons', emoji: 'Emoji' }).setValue(s.arrowStyle).onChange((v) => {
          this.commit(root, (r) => { r.arrowStyle = v === 'emoji' ? 'emoji' : 'icon'; }, true, () => this.display());
        }),
      );
    if (s.arrowStyle === 'emoji') {
      new Setting(el).setName('Previous emoji').addText((t) =>
        t.setValue(s.emojiPrev).onChange((v) => this.commit(root, (r) => { r.emojiPrev = v; }, false)),
      );
      new Setting(el).setName('Next emoji').addText((t) =>
        t.setValue(s.emojiNext).onChange((v) => this.commit(root, (r) => { r.emojiNext = v; }, false)),
      );
    }
    new Setting(el)
      .setName('Create missing notes')
      .setDesc('A dimmed arrow or a command creates the missing note, which starts empty unless a template applies. When off, it only shows a notice.')
      .addToggle((t) => t.setValue(s.createMissing).onChange((v) => this.commit(root, (r) => { r.createMissing = v; }, true)));
  }

  private renderTemplates(el: HTMLElement): void {
    const s = this.settings;
    const root: Target<Settings> = { get: () => this.settings, saved: () => this.plugin.saved, persist: true };
    new Setting(el).setName('Templates').setHeading();
    new Setting(el)
      .setName('Use templates from other plugins')
      .setDesc(
        'Off by default. When on, a built-in kind with an empty template field uses the template set in Daily notes ' +
        'or Periodic Notes. A template entered here always wins.',
      )
      .addToggle((t) => t.setValue(s.useDetectedTemplates).onChange((v) => {
        this.commit(root, (r) => { r.useDetectedTemplates = v; }, true, () => this.display());
      }));
    new Setting(el)
      .setName('Run template commands directly')
      .setDesc(
        'Off by default, because Templater\'s own trigger on new file creation runs <% %> commands in new notes. ' +
        'Turn this on only when that trigger is off. With both off, the commands stay as text.',
      )
      .addToggle((t) => t.setValue(s.runTemplaterDirect).onChange((v) => this.commit(root, (r) => { r.runTemplaterDirect = v; }, true)));
  }

  private renderBuiltin(el: HTMLElement, id: BuiltinId): void {
    const s = this.settings;
    const o = s.builtin[id];
    const target: Target<Settings['builtin'][BuiltinId]> = {
      get: () => this.settings.builtin[id],
      saved: () => this.plugin.saved.builtin[id],
      persist: true,
    };
    const detected = detectBuiltin(this.plugin.app, id);
    const source = detected.source;
    const def = BUILTIN_DEFAULTS[id];
    const problems = new Problems();
    const refresh = () => problems.refresh();

    new Setting(el)
      .setName(`${def.name} notes`)
      .setHeading()
      .setDesc(source ? `Settings detected from ${source}.` : 'No other plugin provides settings for this kind.');
    new Setting(el).setName('Enabled').addToggle((t) => t.setValue(o.enabled).onChange((v) => this.commit(target, (b) => { b.enabled = v; }, true)));

    let inheritDesc = 'Not set: no other plugin provides a folder.';
    if (detected.folder) inheritDesc = `Uses "${detected.folder}" from ${source ?? 'another plugin'}.`;
    else if (source) inheritDesc = `Not set: ${source} provides no folder.`;
    problems.add(this.renderFolder(el, target, o, { inheritLabel: 'Detected folder', inheritDesc, refresh }));

    const formatDesc = detected.format ? `Leave empty to use ${detected.format} from ${source ?? 'another plugin'}.` : `Leave empty for ${def.format}.`;
    new Setting(el)
      .setName('Format')
      .setDesc(`Moment format of the note title. ${formatDesc}`)
      .addText((t) => t.setPlaceholder(detected.format ?? def.format).setValue(o.format).onChange((v) => this.commit(target, (b) => { b.format = v; }, false, refresh)));

    let templateDesc = 'Leave empty for none.';
    if (detected.template && s.useDetectedTemplates) templateDesc = `Leave empty to use ${detected.template} from ${source ?? 'another plugin'}.`;
    else if (detected.template) templateDesc = `${source ?? 'Another plugin'} sets ${detected.template}, which is ignored while "Use templates from other plugins" is off.`;
    new Setting(el)
      .setName('Template')
      .setDesc(`Vault path of the template used when creating a missing note. ${templateDesc}`)
      .addText((t) =>
        t.setPlaceholder(detected.template && s.useDetectedTemplates ? detected.template : 'None').setValue(o.template)
          .onChange((v) => this.commit(target, (b) => { b.template = v; }, false)),
      );

    problems.add(() => {
      const kind = this.plugin.effectiveKinds().find((k) => k.id === id);
      return kind ? validateKind(kind) : null;
    });
    problems.mount(el);
  }

  /** Mode dropdown plus, in path mode, the path field. Returns the check for a missing path. */
  private renderFolder(
    el: HTMLElement,
    target: Target<FolderFields>,
    initial: FolderFields,
    opts: { inheritLabel: string; inheritDesc: string; refresh: () => void },
  ): Check {
    const descs: Record<FolderMode, string> = {
      inherit: opts.inheritDesc,
      root: 'Notes live in the vault root.',
      path: 'Notes live in the folder below.',
    };
    const rejected = this.rejectedFields(initial);
    const mode = rejected.has('folder') ? 'path' : initial.folderMode;
    new Setting(el)
      .setName('Folder')
      .setDesc(descs[mode])
      .addDropdown((d) =>
        d.addOptions({ inherit: opts.inheritLabel, root: 'Vault root', path: 'Folder path' }).setValue(mode).onChange((v) => {
          if (v === 'path' && !target.get()?.folder.trim()) {
            rejected.set('folder', '');
            this.display();
            return;
          }
          rejected.delete('folder');
          this.commit(target, (f) => { f.folderMode = v === 'root' || v === 'path' ? v : 'inherit'; }, true, () => this.display());
        }),
      );
    if (mode !== 'path') return () => null;

    // A folder and its mode take effect together. A blank edit leaves the previous source active.
    const path = new Setting(el).setName('Folder path').setDesc('Vault-relative folder of these notes.');
    const blank = this.addGuardedText(path, target, 'folder', nonblank, opts.refresh, (i) => { i.placeholder = 'Journal'; },
      (row, folder, saved) => {
        row.folder = folder;
        row.folderMode = saved?.folderMode ?? 'path';
      });
    return () => {
      if (!blank()) return null;
      const message = 'Enter a folder path, or choose another folder option.';
      return target.saved()?.folder.trim() ? `${message} The saved path stays until then.` : message;
    };
  }

  private renderCustom(el: HTMLElement): void {
    new Setting(el).setName('Custom kinds').setHeading();
    new Setting(el).setDesc(
      `Extra period kinds such as seasons. A kind steps by "step" units; month-based kinds may use ${LABEL_TOKEN} in the format, ` +
      'filled from the comma-separated labels in order, starting at the anchor month (labels × step must cover 12 months). ' +
      'Wrap literal text in square brackets, e.g. YY-{label} [Season].',
    );
    for (const c of this.settings.custom) {
      const id = c.id;
      this.renderCustomKind(el, c, {
        get: () => this.settings.custom.find((k) => k.id === id),
        saved: () => this.plugin.saved.custom.find((k) => k.id === id),
        persist: true,
      });
    }
    if (this.draft) this.renderCustomKind(el, this.draft, { get: () => this.draft ?? undefined, saved: newCustomKind, persist: false });
    new Setting(el).addButton((b) =>
      b.setButtonText('Add custom kind').setCta().setDisabled(this.draft !== null).onClick(() => {
        this.draft ??= newCustomKind();
        this.display();
      }),
    );
  }

  /** Move a named draft into settings with a pin from its name, then save. It stays a draft while settings reload. */
  private confirmDraft(): boolean {
    const draft = this.draft;
    const name = draft?.name.trim();
    if (!draft || !name || this.rejected.get(draft)?.size || this.plugin.reloading) return false;
    const custom = this.settings.custom;
    custom.push({ ...draft, name, id: allocateCustomId(name, custom) });
    this.draft = null;
    void this.save();
    return true;
  }

  private renderCustomKind(el: HTMLElement, c: CustomKindSettings, target: Target<CustomKindSettings>): void {
    const isDraft = !target.persist;
    const problems = new Problems();
    const refresh = () => problems.refresh();
    const text = (setting: Setting, get: () => string, set: (k: CustomKindSettings, v: string) => void, placeholder = '') =>
      setting.addText((t) => t.setPlaceholder(placeholder).setValue(get()).onChange((v) => this.commit(target, (k) => set(k, v), false, refresh)));
    const number = (setting: Setting, key: 'step' | 'anchorMonth', max: number | undefined, message: string): void => {
      const invalid = this.addGuardedText(setting, target, key, wholeNumber(1, max), refresh, (i) => {
        i.type = 'number';
        i.min = '1';
        if (max !== undefined) i.max = String(max);
      });
      problems.add(() => {
        if (!invalid()) return null;
        return isDraft ? message : `${message} The saved value stays until then.`;
      });
    };

    new Setting(el)
      .setName(isDraft ? 'New kind' : c.name)
      .setHeading()
      .addToggle((t) => t.setTooltip('Enabled').setValue(c.enabled).onChange((v) => this.commit(target, (k) => { k.enabled = v; }, true)))
      .addExtraButton((b) => b.setIcon('trash').setTooltip(isDraft ? 'Discard this kind' : 'Delete this kind').onClick(() => {
        if (isDraft) {
          this.draft = null;
        } else {
          const custom = this.settings.custom;
          const at = custom.findIndex((k) => k.id === c.id);
          if (at >= 0) custom.splice(at, 1);
          void this.save();
        }
        this.display();
      }));

    const nameSetting = new Setting(el)
      .setName('Name')
      .setDesc(isDraft
        ? 'The pin for [!periodic|<pin>] is assigned when you create the kind, from this name.'
        : `Pin: [!periodic|${c.id}]. Renaming keeps this pin.`);
    const nameBlank = this.addGuardedText(nameSetting, target, 'name', nonblank, refresh, (i) => { i.placeholder = 'Season'; });
    problems.add(() => {
      if (!nameBlank()) return null;
      return isDraft ? 'A name is required to create the kind.' : 'A name is required. The saved name stays until you type a new one.';
    });

    problems.add(this.renderFolder(el, target, c, { inheritLabel: 'Not set', inheritDesc: 'Not set: no folder is configured for this kind.', refresh }));
    text(new Setting(el).setName('Format'), () => c.format, (k, v) => { k.format = v; }, 'YY-{label} [Season]');
    new Setting(el).setName('Unit').addDropdown((d) => {
      const options: Record<string, string> = {};
      for (const u of UNITS) options[u] = UNIT_LABELS[u];
      d.addOptions(options).setValue(c.unit).onChange((v) => this.commit(target, (k) => { k.unit = v as Unit; }, true, refresh));
    });
    number(
      new Setting(el).setName('Step').setDesc('Units per period (3 months for a season).'),
      'step', undefined, 'Step must be a whole number of at least 1.',
    );
    number(
      new Setting(el).setName('Anchor month').setDesc('1–12: month in which the first label\'s period starts (a winter starting in month 12 uses 12).'),
      'anchorMonth', 12, 'Anchor month must be a whole number from 1 to 12.',
    );
    text(new Setting(el).setName('Labels').setDesc('Comma-separated, in order from the anchor month.'), () => c.labels, (k, v) => { k.labels = v; }, 'Winter, Spring, Summer, Fall');
    text(new Setting(el).setName('Template'), () => c.template, (k, v) => { k.template = v; }, 'None');
    if (isDraft) {
      new Setting(el).addButton((b) => b.setButtonText('Create kind').setCta().onClick(() => {
        if (this.confirmDraft()) this.display();
        else refresh();
      }));
    }

    problems.add(() => {
      const current = target.get();
      const kind: PeriodKind | undefined = current ? customKinds({ ...this.settings, custom: [current] })[0] : undefined;
      return kind ? validateKind(kind) : null;
    });
    problems.mount(el);
  }
}
