// test/mocks/obsidian.ts — the `obsidian` package is types-only at runtime; this stub
// provides the runtime symbols src/ imports. `moment` is the real library: the copy that
// `obsidian` depends on, pinned to the version Obsidian bundles, so date tests exercise the
// same behaviour as the app. package.json does not list it.
import realMoment from 'moment';
import type { PaneType } from 'obsidian';

export const moment = realMoment;

export class Component {
  private readonly cleanups: (() => void)[] = [];
  load(): void { this.onload(); }
  unload(): void { this.onunload(); for (const cleanup of this.cleanups.splice(0)) cleanup(); }
  onload(): void {}
  onunload(): void {}
  register(cleanup: () => void): void { this.cleanups.push(cleanup); }
  registerEvent(ref: { off(): void }): void { this.register(() => ref.off()); }
  registerDomEvent(doc: Document, type: 'click', cb: (evt: MouseEvent) => void, options: AddEventListenerOptions): void {
    doc.addEventListener(type, cb, options);
    this.register(() => doc.removeEventListener(type, cb, options));
  }
}
export class MarkdownRenderChild extends Component {
  constructor(public containerEl: HTMLElement) { super(); }
}
export class Plugin extends Component {
  app: unknown;
  /** Tabs passed to addSettingTab, so tests can drive the registered tab. */
  settingTabs: unknown[] = [];
  constructor(app?: unknown, public manifest?: unknown) { super(); this.app = app; }
  async loadData(): Promise<unknown> { return {}; }
  async saveData(): Promise<void> {}
  addCommand(): void {}
  addSettingTab(tab: unknown): void { this.settingTabs.push(tab); }
  registerMarkdownPostProcessor(): void {}
}

/** Obsidian's debounce: `resetTimer` restarts the wait on every call; `run` flushes a pending call. */
export function debounce<T extends unknown[]>(cb: (...args: T) => unknown, timeout = 0, resetTimer = false) {
  let timer: number | null = null;
  let pending: T | null = null;
  const fire = (): unknown => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    const args = pending;
    pending = null;
    return args ? cb(...args) : undefined;
  };
  const debounced = (...args: T) => {
    pending = args;
    if (timer !== null && !resetTimer) return debounced;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(fire, timeout);
    return debounced;
  };
  debounced.cancel = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    pending = null;
    return debounced;
  };
  debounced.run = fire;
  return debounced;
}

// Setting controls are real DOM elements whose onChange/onClick fire from DOM events, so jsdom
// tests type, select and click the way a user does. Only the methods src/ uses.
type Handler<V> = (value: V) => unknown;

export class TextComponent {
  inputEl: HTMLInputElement;
  constructor(containerEl: HTMLElement) { this.inputEl = containerEl.createEl('input', { attr: { type: 'text' } }); }
  getValue(): string { return this.inputEl.value; }
  setValue(value: string): this { this.inputEl.value = value; return this; }
  setPlaceholder(placeholder: string): this { this.inputEl.placeholder = placeholder; return this; }
  setDisabled(disabled: boolean): this { this.inputEl.disabled = disabled; return this; }
  onChange(cb: Handler<string>): this { this.inputEl.addEventListener('input', () => void cb(this.inputEl.value)); return this; }
}
export class ToggleComponent {
  toggleEl: HTMLElement;
  inputEl: HTMLInputElement;
  constructor(containerEl: HTMLElement) {
    this.toggleEl = containerEl.createDiv({ cls: 'checkbox-container' });
    this.inputEl = this.toggleEl.createEl('input', { attr: { type: 'checkbox' } });
  }
  getValue(): boolean { return this.inputEl.checked; }
  setValue(on: boolean): this { this.inputEl.checked = on; return this; }
  setTooltip(text: string): this { this.toggleEl.setAttribute('aria-label', text); return this; }
  setDisabled(disabled: boolean): this { this.inputEl.disabled = disabled; return this; }
  onChange(cb: Handler<boolean>): this { this.inputEl.addEventListener('change', () => void cb(this.inputEl.checked)); return this; }
}
export class DropdownComponent {
  selectEl: HTMLSelectElement;
  constructor(containerEl: HTMLElement) { this.selectEl = containerEl.createEl('select'); }
  addOption(value: string, display: string): this { this.selectEl.createEl('option', { text: display, attr: { value } }); return this; }
  addOptions(options: Record<string, string>): this { for (const [v, d] of Object.entries(options)) this.addOption(v, d); return this; }
  getValue(): string { return this.selectEl.value; }
  setValue(value: string): this { this.selectEl.value = value; return this; }
  setDisabled(disabled: boolean): this { this.selectEl.disabled = disabled; return this; }
  onChange(cb: Handler<string>): this { this.selectEl.addEventListener('change', () => void cb(this.selectEl.value)); return this; }
}
export class ButtonComponent {
  buttonEl: HTMLButtonElement;
  constructor(containerEl: HTMLElement) { this.buttonEl = containerEl.createEl('button'); }
  setButtonText(text: string): this { this.buttonEl.textContent = text; return this; }
  setCta(): this { this.buttonEl.classList.add('mod-cta'); return this; }
  setWarning(): this { this.buttonEl.classList.add('mod-warning'); return this; }
  setIcon(icon: string): this { this.buttonEl.setAttribute('data-icon', icon); return this; }
  setTooltip(text: string): this { this.buttonEl.setAttribute('aria-label', text); return this; }
  setDisabled(disabled: boolean): this { this.buttonEl.disabled = disabled; return this; }
  onClick(cb: (evt: MouseEvent) => unknown): this { this.buttonEl.addEventListener('click', (evt) => void cb(evt)); return this; }
}
export class ExtraButtonComponent {
  extraSettingsEl: HTMLElement;
  constructor(containerEl: HTMLElement) { this.extraSettingsEl = containerEl.createDiv({ cls: 'clickable-icon extra-setting-button' }); }
  setIcon(icon: string): this { this.extraSettingsEl.setAttribute('data-icon', icon); return this; }
  setTooltip(text: string): this { this.extraSettingsEl.setAttribute('aria-label', text); return this; }
  setDisabled(disabled: boolean): this { this.extraSettingsEl.classList.toggle('is-disabled', disabled); return this; }
  onClick(cb: () => unknown): this { this.extraSettingsEl.addEventListener('click', () => void cb()); return this; }
}

export class PluginSettingTab {
  containerEl: HTMLElement;
  constructor(public app: unknown, public plugin: unknown) {
    this.containerEl = typeof document === 'undefined' ? (undefined as unknown as HTMLElement) : document.createElement('div');
  }
  display(): void {}
  hide(): void { this.containerEl.replaceChildren(); }
}
export class Setting {
  settingEl: HTMLElement;
  infoEl: HTMLElement;
  nameEl: HTMLElement;
  descEl: HTMLElement;
  controlEl: HTMLElement;
  constructor(public containerEl: HTMLElement) {
    this.settingEl = containerEl.createDiv({ cls: 'setting-item' });
    this.infoEl = this.settingEl.createDiv({ cls: 'setting-item-info' });
    this.nameEl = this.infoEl.createDiv({ cls: 'setting-item-name' });
    this.descEl = this.infoEl.createDiv({ cls: 'setting-item-description' });
    this.controlEl = this.settingEl.createDiv({ cls: 'setting-item-control' });
  }
  setName(name: string): this { this.nameEl.textContent = name; return this; }
  setDesc(desc: string): this { this.descEl.textContent = desc; return this; }
  setHeading(): this { this.settingEl.classList.add('setting-item-heading'); return this; }
  setClass(cls: string): this { this.settingEl.classList.add(cls); return this; }
  setDisabled(disabled: boolean): this { this.settingEl.classList.toggle('is-disabled', disabled); return this; }
  addText(cb: (c: TextComponent) => unknown): this { cb(new TextComponent(this.controlEl)); return this; }
  addToggle(cb: (c: ToggleComponent) => unknown): this { cb(new ToggleComponent(this.controlEl)); return this; }
  addDropdown(cb: (c: DropdownComponent) => unknown): this { cb(new DropdownComponent(this.controlEl)); return this; }
  addButton(cb: (c: ButtonComponent) => unknown): this { cb(new ButtonComponent(this.controlEl)); return this; }
  addExtraButton(cb: (c: ExtraButtonComponent) => unknown): this { cb(new ExtraButtonComponent(this.controlEl)); return this; }
}
export class Notice { static last: string | null = null; constructor(public message: string) { Notice.last = message; } }
export const Platform = { isMobile: false, isPhone: false, isTablet: false, isMobileApp: false };
export class TAbstractFile { path = ''; name = ''; }
export class TFile extends TAbstractFile { basename = ''; extension = 'md'; }
export class TFolder extends TAbstractFile { children: TAbstractFile[] = []; }
export class View {
  navigation = false;
  constructor(public containerEl: HTMLElement) {}
}
export class FileView extends View {
  override navigation = true;
  constructor(containerEl: HTMLElement, public file: TFile | null) { super(containerEl); }
}
export const Keymap = {
  isModEvent(evt?: MouseEvent | null): PaneType | boolean {
    if (!evt) return false;
    if (evt.metaKey || evt.ctrlKey) {
      if (evt.altKey) return evt.shiftKey ? 'window' : 'split';
      return 'tab';
    }
    return evt.button === 1 ? 'tab' : false;
  },
};
export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
}
export function setIcon(el: HTMLElement, icon: string): void { el.setAttribute('data-icon', icon); }
export function setTooltip(el: HTMLElement, text: string): void { el.setAttribute('aria-label', text); }
