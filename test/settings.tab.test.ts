// @vitest-environment jsdom
import { Notice } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PeriodicHeaderCalloutPlugin from '../src/main';
import { normalizeSettings, type Settings } from '../src/settings/model';
import type { PeriodicSettingTab } from '../src/settings/tab';

/** The mock records the last notice; the real class has no such field. */
const notices = Notice as unknown as { last: string | null };
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)) as T);

interface Harness {
  plugin: PeriodicHeaderCalloutPlugin;
  tab: PeriodicSettingTab;
  el: HTMLElement;
  /** Every object passed to saveData, cloned at call time. */
  saves: Settings[];
  /** What loadData returns, as in Obsidian: `null` for a missing file, `undefined` for an unreadable one. */
  disk: () => unknown;
  setDisk: (data: unknown) => void;
}

interface Options {
  app?: Record<string, unknown>;
  /** Replaces the default immediate write; receives the data and the default writer. */
  saveData?: (data: Settings, write: (d: Settings) => void) => Promise<void>;
  /** data.json cannot be read or parsed when the plugin loads. */
  unreadable?: boolean;
}

async function open(data: unknown = {}, opts: Options = {}): Promise<Harness> {
  const app = { workspace: { on: () => ({ off: () => {} }) }, vault: { on: () => ({ off: () => {} }) }, ...opts.app };
  const plugin = new PeriodicHeaderCalloutPlugin(app as never, {} as never);
  let disk = opts.unreadable ? undefined : clone(data);
  const saves: Settings[] = [];
  const write = (d: Settings): void => { disk = clone(d); };
  plugin.loadData = () => Promise.resolve(clone(disk));
  plugin.saveData = (d: Settings) => {
    saves.push(clone(d));
    return opts.saveData ? opts.saveData(clone(d), write) : Promise.resolve(write(d));
  };
  await plugin.onload();
  const tab = (plugin as unknown as { settingTabs: PeriodicSettingTab[] }).settingTabs[0]!;
  show(tab);
  return { plugin, tab, el: tab.containerEl, saves, disk: () => disk, setDisk: (d) => { disk = clone(d); } };
}

/** Obsidian calls display() each time it opens the same imperative tab. */
function show(tab: { display(): void }): void {
  tab.display();
}

/** Close the tab, flush pending work, then load what was written into a fresh plugin and tab. */
async function reopen(h: Harness): Promise<Harness> {
  h.tab.hide();
  await vi.runAllTimersAsync();
  return open(h.disk());
}

const nameOf = (s: Element): string => s.querySelector('.setting-item-name')?.textContent ?? '';
const isHeading = (s: Element): boolean => s.classList.contains('setting-item-heading');

/** The elements under the heading named `heading`, up to the next heading. */
function section(el: HTMLElement, heading: string): Element[] {
  const items = Array.from(el.children);
  const start = items.findIndex((s) => isHeading(s) && nameOf(s) === heading);
  if (start < 0) throw new Error(`No section "${heading}"`);
  const rest = items.slice(start + 1);
  const end = rest.findIndex(isHeading);
  return [items[start]!, ...(end < 0 ? rest : rest.slice(0, end))];
}
function field(el: HTMLElement, heading: string, name: string): Element | undefined {
  return section(el, heading).find((s) => !isHeading(s) && nameOf(s) === name);
}
function control<T extends Element>(el: HTMLElement, heading: string, name: string, selector: string): T {
  const found = field(el, heading, name)?.querySelector<T>(selector);
  if (!found) throw new Error(`No ${selector} for "${name}" in "${heading}"`);
  return found;
}
const input = (el: HTMLElement, heading: string, name: string) => control<HTMLInputElement>(el, heading, name, 'input[type="text"]');
const numberInput = (el: HTMLElement, heading: string, name: string) => control<HTMLInputElement>(el, heading, name, 'input[type="number"]');
const select = (el: HTMLElement, heading: string, name: string) => control<HTMLSelectElement>(el, heading, name, 'select');
const toggleOf = (el: HTMLElement, heading: string, name: string) => control<HTMLInputElement>(el, heading, name, 'input[type="checkbox"]');
const problem = (el: HTMLElement, heading: string): string =>
  section(el, heading).filter((s) => s.classList.contains('phc-validation')).map((s) => s.textContent).join(' ');
const desc = (el: HTMLElement, heading: string, name?: string): string =>
  (name ? field(el, heading, name) : section(el, heading)[0])?.querySelector('.setting-item-description')?.textContent ?? '';

function typeInto(i: HTMLInputElement, text: string): void {
  for (const ch of text) {
    i.value += ch;
    i.dispatchEvent(new Event('input'));
  }
}
function replace(i: HTMLInputElement, text: string): void {
  i.value = text;
  i.dispatchEvent(new Event('input'));
}
/** Delete one character at a time, so every shorter value reaches the field's handler. */
function backspace(i: HTMLInputElement): void {
  while (i.value) replace(i, i.value.slice(0, -1));
}
function choose(s: HTMLSelectElement, value: string): void {
  s.value = value;
  s.dispatchEvent(new Event('change'));
}
function flip(t: HTMLInputElement): void {
  t.checked = !t.checked;
  t.dispatchEvent(new Event('change'));
}

/** Like Obsidian with a read-only file: saveData resolves and the file keeps its content. */
function failWrites(h: Harness) {
  return vi.spyOn(h.plugin, 'saveData').mockResolvedValue(undefined);
}
const setTemplate = (h: Harness, text: string): void => replace(input(h.el, 'Daily notes', 'Template'), text);
const dailyOf = (data: unknown) => normalizeSettings(data).builtin.daily;

/** Pause one save that still contains the original opt-in. Later writes run normally. */
async function startDelayedSave() {
  const h = await open({ runTemplaterDirect: true });
  const save = h.plugin.saveData.bind(h.plugin);
  let finish!: () => void;
  const writes = vi.spyOn(h.plugin, 'saveData').mockImplementationOnce((data: Settings) => new Promise((resolve) => {
    finish = () => resolve(save(data));
  }));
  flip(toggleOf(h.el, 'Arrows', 'Create missing notes'));
  await vi.runAllTimersAsync();
  expect(h.plugin.saved).toEqual(normalizeSettings(h.disk()));
  return { h, finish, writes };
}

function button(el: HTMLElement, text: string): HTMLButtonElement {
  const found = Array.from(el.querySelectorAll('button')).find((b) => b.textContent === text);
  if (!found) throw new Error(`No button "${text}"`);
  return found;
}
const trash = (el: HTMLElement, heading: string): HTMLElement => section(el, heading)[0]!.querySelector<HTMLElement>('[data-icon="trash"]')!;

/** Path mode, then type the folder: the path field only exists in path mode. */
function typeFolder(el: HTMLElement, heading: string, folder: string): void {
  const mode = field(el, heading, 'Folder')?.querySelector('select');
  if (mode) choose(mode, 'path');
  typeInto(input(el, heading, field(el, heading, 'Folder path') ? 'Folder path' : 'Folder'), folder);
}

const SEASON = { id: 'season', name: 'Season', folderMode: 'path', folder: 'P/Seasons', format: 'YY-{label} [Season]', unit: 'month', step: 3, anchorMonth: 12, labels: 'Winter, Spring, Summer, Fall' };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 2, 4, 12));
  notices.last = null;
});
afterEach(() => {
  vi.useRealTimers();
});

describe('settings tab persistence', () => {
  it('edit two fields and reopen', async () => {
    const h = await open();
    typeFolder(h.el, 'Daily notes', 'Journal');
    replace(input(h.el, 'Daily notes', 'Template'), 'Templates/Daily.md');
    const saved = (await reopen(h)).plugin.settings;
    expect(saved.builtin.daily.folder).toBe('Journal');
    expect(saved.builtin.daily).toMatchObject({ folderMode: 'path', template: 'Templates/Daily.md' });
  });

  it('add and rename Season', async () => {
    const h = await open();
    button(h.el, 'Add custom kind').click();
    typeInto(input(h.el, 'New kind', 'Name'), 'Season');
    button(h.el, 'Create kind').click();
    await vi.runAllTimersAsync();
    replace(input(h.el, 'Season', 'Name'), 'Seasons');
    const reopened = (await reopen(h)).plugin.settings;
    expect(reopened.custom[0]?.id).toBe('season');
    expect(reopened.custom[0]?.name).toBe('Seasons');
  });

  it('opens without saving and keeps legacy data as loaded', async () => {
    const legacy = { arrowStyle: 'emoji', emojiPrev: '◀️', builtin: { daily: { folder: 'D', template: 'T.md' } }, custom: [{ name: 'Season', format: 'YY' }] };
    const h = await open(legacy);
    expect(h.saves).toHaveLength(0);
    expect(input(h.el, 'Daily notes', 'Folder path').value).toBe('D');
    expect(h.disk()).toEqual(legacy);
  });

  it('writes saves in order when an earlier save is still pending', async () => {
    const pending: (() => void)[] = [];
    const h = await open({}, { saveData: (d, write) => new Promise((resolve) => pending.push(() => { write(d); resolve(); })) });
    replace(input(h.el, 'Daily notes', 'Format'), 'YYYY-MM-DD');
    await vi.runAllTimersAsync();
    replace(input(h.el, 'Daily notes', 'Template'), 'T.md');
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(1);
    pending.shift()!();
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(2);
    pending.shift()!();
    await vi.runAllTimersAsync();
    expect(normalizeSettings(h.disk()).builtin.daily).toMatchObject({ format: 'YYYY-MM-DD', template: 'T.md' });
  });

  it('reports a failed save and still saves the next edit', async () => {
    let fail = true;
    const h = await open({}, {
      saveData: (d, write) => {
        if (fail) { fail = false; return Promise.reject(new Error('disk full')); }
        write(d);
        return Promise.resolve();
      },
    });
    replace(input(h.el, 'Daily notes', 'Format'), 'YYYY-MM-DD');
    await vi.runAllTimersAsync();
    expect(notices.last).toMatch(/could not be saved/);
    replace(input(h.el, 'Daily notes', 'Template'), 'T.md');
    const saved = (await reopen(h)).plugin.settings;
    expect(saved.builtin.daily).toMatchObject({ format: 'YYYY-MM-DD', template: 'T.md' });
  });

  it('restores the persisted folder after a rejected save', async () => {
    const h = await open({ builtin: { daily: { folder: 'Journal' } } }, {
      saveData: (data, write) => {
        if (data.builtin.daily.folder === 'Failed') return Promise.reject(new Error('disk full'));
        return Promise.resolve(write(data));
      },
    });
    const live = h.plugin.settings;
    replace(input(h.el, 'Daily notes', 'Folder path'), 'Failed');
    await vi.runAllTimersAsync();
    expect(notices.last).toMatch(/could not be saved/);
    replace(input(h.el, 'Daily notes', 'Folder path'), '');
    expect(live.builtin.daily.folder).toBe('Journal');
    expect(h.plugin.saved).toEqual(normalizeSettings(h.disk()));
    // Leave path mode and return to it to show the restored value in the input.
    choose(select(h.el, 'Daily notes', 'Folder'), 'root');
    choose(select(h.el, 'Daily notes', 'Folder'), 'path');
    await vi.runAllTimersAsync();
    expect(input(h.el, 'Daily notes', 'Folder path').value).toBe('Journal');
    expect(h.plugin.settings).toBe(live);
    expect(normalizeSettings(h.disk())).toEqual(live);
  });

  it('keeps a synced opt-out through an overlapping save and restart', async () => {
    const { h, finish } = await startDelayedSave();
    const synced = { runTemplaterDirect: false, builtin: { daily: { template: 'Synced.md' } } };
    h.setDisk(synced);
    const reload = h.plugin.onExternalSettingsChange();
    finish();
    await reload;
    expect(normalizeSettings(h.disk()).runTemplaterDirect).toBe(false);
    expect(h.plugin.saved).toEqual(normalizeSettings(synced));
    expect(h.plugin.settings).toEqual(h.plugin.saved);
    expect(toggleOf(h.el, 'Templates', 'Run template commands directly').checked).toBe(false);
    expect(input(h.el, 'Daily notes', 'Template').value).toBe('Synced.md');
    expect((await reopen(h)).plugin.settings.runTemplaterDirect).toBe(false);
  });

  it('keeps a second external edit seen on the original write readback', async () => {
    const { h, finish, writes } = await startDelayedSave();
    h.setDisk({ runTemplaterDirect: false });
    const reload = h.plugin.onExternalSettingsChange();
    finish();
    const latest = { builtin: { daily: { template: 'Latest.md' } }, extra: 1 };
    h.setDisk(latest);
    await reload;
    expect(h.disk()).toEqual(latest);
    expect(h.plugin.settings).toEqual(normalizeSettings(latest));
    expect(h.plugin.saved).toEqual(h.plugin.settings);
    expect(writes).toHaveBeenCalledTimes(1);
  });

  it('restores a captured edit when only the original write readback fails', async () => {
    const { h, finish, writes } = await startDelayedSave();
    const synced = { runTemplaterDirect: false, extra: 1 };
    h.setDisk(synced);
    const reload = h.plugin.onExternalSettingsChange();
    vi.spyOn(h.plugin, 'loadData').mockResolvedValueOnce(undefined);
    finish();
    await reload;
    expect(h.disk()).toEqual(synced);
    expect(h.plugin.saved).toEqual(normalizeSettings(synced));
    expect(h.plugin.settings).toEqual(h.plugin.saved);
    expect(writes).toHaveBeenCalledTimes(2);
  });

  it.each(['local write', 'newer edit', 'deletion'])('checks what survived an unreadable interval: %s', async (result) => {
    const { h, finish, writes } = await startDelayedSave();
    const synced = { runTemplaterDirect: false, extra: 1 };
    h.setDisk(synced);
    const reload = h.plugin.onExternalSettingsChange();
    const unreadable = vi.spyOn(h.plugin, 'loadData').mockResolvedValue(undefined);
    finish();
    await reload;
    expect(writes).toHaveBeenCalledTimes(1);
    unreadable.mockRestore();
    const latest = result === 'deletion' ? null : { builtin: { daily: { template: 'Latest.md' } }, extra: 2 };
    if (result !== 'local write') h.setDisk(latest);
    await h.plugin.onExternalSettingsChange();
    await vi.runAllTimersAsync();
    expect(writes).toHaveBeenCalledTimes(result === 'local write' ? 2 : 1);
    expect(h.disk()).toEqual(result === 'local write' ? synced : latest);
    if (result !== 'deletion') expect(h.plugin.settings).toEqual(normalizeSettings(h.disk()));
  });

  it('keeps the newest external edit if sync runs again during recovery', async () => {
    const { h, finish, writes } = await startDelayedSave();
    const live = h.plugin.settings;
    let recover!: () => void;
    writes.mockImplementationOnce((data: Settings) => new Promise((resolve) => {
      recover = () => resolve(h.setDisk(data));
    }));
    h.setDisk({ runTemplaterDirect: false });
    const first = h.plugin.onExternalSettingsChange();
    finish();
    await vi.runAllTimersAsync();
    const latest = { runTemplaterDirect: false, builtin: { daily: { template: 'Latest.md' } }, extra: 1 };
    h.setDisk(latest);
    const second = h.plugin.onExternalSettingsChange();
    recover();
    await Promise.all([first, second]);
    expect(h.disk()).toEqual(latest);
    expect(h.plugin.settings).toBe(live);
    expect(live).toEqual(normalizeSettings(latest));
    expect(h.plugin.saved).toEqual(live);
    expect(input(h.el, 'Daily notes', 'Template').value).toBe('Latest.md');
  });

  it('keeps an external edit already on disk before a queued save starts', async () => {
    const h = await open({ runTemplaterDirect: true });
    flip(toggleOf(h.el, 'Arrows', 'Create missing notes'));
    h.setDisk({ runTemplaterDirect: false });
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    expect(h.plugin.saved).toEqual(normalizeSettings(h.disk()));
    expect(toggleOf(h.el, 'Templates', 'Run template commands directly').checked).toBe(false);
    expect(notices.last).toMatch(/conflict/i);
  });

  it('warns when sync changed the file during a save and only the saved values are left', async () => {
    const { h, finish, writes } = await startDelayedSave();
    h.setDisk({ runTemplaterDirect: false });
    vi.spyOn(h.plugin, 'loadData').mockImplementationOnce(async () => {
      await Promise.resolve();
      return clone(h.disk());
    });
    const reload = h.plugin.onExternalSettingsChange();
    finish();
    await reload;
    expect(notices.last).toMatch(/conflict/i);
    expect(h.plugin.saved).toEqual(normalizeSettings(h.disk()));
    expect(h.plugin.settings).toEqual(h.plugin.saved);
    expect(toggleOf(h.el, 'Templates', 'Run template commands directly').checked).toBe(true);
    expect(writes).toHaveBeenCalledTimes(1);
  });

  describe('when writing the synced settings back fails', () => {
    const synced = { runTemplaterDirect: false, builtin: { daily: { template: 'Synced.md' } }, extra: 1 };

    /** A save replaced the synced file, and the write that should restore it changes nothing. */
    async function failRecovery() {
      const started = await startDelayedSave();
      const { h, finish, writes } = started;
      writes.mockResolvedValueOnce(undefined);
      h.setDisk(synced);
      const reload = h.plugin.onExternalSettingsChange();
      finish();
      await reload;
      expect(writes).toHaveBeenCalledTimes(2);
      return started;
    }

    it('uses the synced settings and writes them again later', async () => {
      const { h } = await failRecovery();
      expect(notices.last).toMatch(/conflict/i);
      expect(normalizeSettings(h.disk()).runTemplaterDirect).toBe(true);
      expect(h.plugin.settings).toEqual(normalizeSettings(synced));
      expect(h.plugin.saved).toEqual(normalizeSettings(synced));
      expect(toggleOf(h.el, 'Templates', 'Run template commands directly').checked).toBe(false);
      await vi.runAllTimersAsync();
      expect(h.disk()).toEqual(synced);
    });

    it('adds the next edit to the synced settings', async () => {
      const { h } = await failRecovery();
      notices.last = null;
      flip(toggleOf(h.el, 'Templates', 'Use templates from other plugins'));
      await vi.advanceTimersByTimeAsync(0);
      expect(normalizeSettings(h.disk())).toMatchObject({ useDetectedTemplates: true, runTemplaterDirect: false });
      expect(dailyOf(h.disk()).template).toBe('Synced.md');
      expect(notices.last).toBeNull();
    });

    it('leaves a newer external version alone', async () => {
      const { h, writes } = await failRecovery();
      const newer = { builtin: { daily: { template: 'Newer.md' } } };
      h.setDisk(newer);
      await vi.runAllTimersAsync();
      expect(h.disk()).toEqual(newer);
      expect(writes).toHaveBeenCalledTimes(2);
      expect(h.plugin.settings).toEqual(normalizeSettings(newer));
    });

    it('does not recreate a file deleted before the retry', async () => {
      const { h, writes } = await failRecovery();
      h.setDisk(null);
      await vi.runAllTimersAsync();
      expect(h.disk()).toBeNull();
      expect(writes).toHaveBeenCalledTimes(2);
    });

    it('stops trying after the plugin was unloaded', async () => {
      const { h, writes } = await failRecovery();
      h.plugin.unload();
      await vi.runAllTimersAsync();
      expect(writes).toHaveBeenCalledTimes(2);
    });

    it('does not start a recovery write if unloaded during the retry read', async () => {
      const { h, writes } = await failRecovery();
      let finish!: () => void;
      vi.spyOn(h.plugin, 'loadData').mockImplementationOnce(() => new Promise((resolve) => {
        finish = () => resolve(clone(h.disk()));
      }));
      await vi.runAllTimersAsync();
      h.plugin.unload();
      finish();
      await vi.runAllTimersAsync();
      expect(writes).toHaveBeenCalledTimes(2);
    });

    it('retries recovery on an unchanged callback without saving intermediate typing', async () => {
      const { h } = await failRecovery();
      setTemplate(h, 'Partial');
      await h.plugin.onExternalSettingsChange();
      expect(h.disk()).toEqual(synced);
      setTemplate(h, 'Complete.md');
      await vi.runAllTimersAsync();
      expect(dailyOf(h.disk()).template).toBe('Complete.md');
    });
  });

  it('shows no conflict when the file is touched or rewritten unchanged after a save', async () => {
    const h = await open();
    setTemplate(h, 'Mine.md');
    await vi.runAllTimersAsync();
    const before = clone(h.disk());
    await h.plugin.onExternalSettingsChange();
    await h.plugin.onExternalSettingsChange();
    expect(notices.last).toBeNull();
    expect(h.disk()).toEqual(before);
    expect(h.saves).toHaveLength(1);
  });

  it('keeps typing that is not saved yet when the file is only touched', async () => {
    const h = await open({ builtin: { daily: { template: 'Old.md' } } });
    setTemplate(h, 'Typed');
    await h.plugin.onExternalSettingsChange();
    expect(h.saves).toHaveLength(0);
    setTemplate(h, 'Typed.md');
    await vi.advanceTimersByTimeAsync(499);
    await h.plugin.onExternalSettingsChange();
    expect(h.saves).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.saves).toHaveLength(1);
    expect(dailyOf(h.disk()).template).toBe('Typed.md');
    expect(notices.last).toBeNull();
  });

  describe('a write that fails without an error', () => {
    it('is reported, and the next edit saves both changes', async () => {
      const h = await open({ builtin: { daily: { template: 'Old.md' } } });
      const write = failWrites(h);
      setTemplate(h, 'New.md');
      await vi.runAllTimersAsync();
      expect(notices.last).toMatch(/could not be saved/);
      expect(h.plugin.saved.builtin.daily.template).toBe('Old.md');
      write.mockRestore();
      notices.last = null;
      flip(toggleOf(h.el, 'Arrows', 'Create missing notes'));
      await vi.runAllTimersAsync();
      expect(notices.last).toBeNull();
      expect(normalizeSettings(h.disk())).toMatchObject({ createMissing: false, builtin: { daily: { template: 'New.md' } } });
    });

    it('is reported on a fresh install, and the next edit creates the file', async () => {
      const h = await open(null);
      expect(h.plugin.settings.createMissing).toBe(true);
      expect(notices.last).toBeNull();
      const write = failWrites(h);
      setTemplate(h, 'New.md');
      await vi.runAllTimersAsync();
      expect(notices.last).toMatch(/could not be saved/);
      expect(h.disk()).toBeNull();
      write.mockRestore();
      setTemplate(h, 'Newer.md');
      await vi.runAllTimersAsync();
      expect(dailyOf(h.disk()).template).toBe('Newer.md');
    });

    it('is not mistaken for a sync change that lands right after the write', async () => {
      const h = await open();
      const synced = { createMissing: false };
      vi.spyOn(h.plugin, 'saveData').mockImplementationOnce(async () => { h.setDisk(synced); });
      setTemplate(h, 'Mine.md');
      await vi.runAllTimersAsync();
      expect(notices.last).toMatch(/conflict/i);
      expect(h.disk()).toEqual(synced);
      expect(h.plugin.settings).toEqual(normalizeSettings(synced));
    });
  });

  describe('a file that cannot be read', () => {
    const own = { createMissing: false, builtin: { daily: { template: 'Own.md' } } };

    it('keeps the last settings during a session, warns once and writes nothing', async () => {
      const h = await open(own);
      h.setDisk(undefined);
      await h.plugin.onExternalSettingsChange();
      expect(notices.last).toMatch(/cannot be read/);
      expect(h.plugin.settings).toEqual(normalizeSettings(own));
      notices.last = null;
      await h.plugin.onExternalSettingsChange();
      expect(notices.last).toBeNull();
      flip(toggleOf(h.el, 'Templates', 'Use templates from other plugins'));
      await vi.runAllTimersAsync();
      expect(notices.last).toMatch(/could not be saved.*cannot be read/);
      expect(h.saves).toHaveLength(0);
      expect(h.plugin.settings.createMissing).toBe(false);
    });

    it('saves the waiting edit once the old content is readable again', async () => {
      const h = await open(own);
      h.setDisk(undefined);
      setTemplate(h, 'Edited.md');
      await vi.runAllTimersAsync();
      expect(h.saves).toHaveLength(0);
      h.setDisk(own);
      notices.last = null;
      await h.plugin.onExternalSettingsChange();
      expect(normalizeSettings(h.disk())).toMatchObject({ createMissing: false, builtin: { daily: { template: 'Edited.md' } } });
      expect(notices.last).toBeNull();
    });

    async function failReadback(result: 'unchanged' | 'written' = 'unchanged', previous: unknown = own) {
      const h = await open(own);
      h.setDisk(previous);
      const writes = vi.spyOn(h.plugin, 'saveData').mockImplementationOnce(async (data) => {
        if (result === 'written') h.setDisk(data);
        vi.spyOn(h.plugin, 'loadData').mockResolvedValueOnce(undefined);
      });
      setTemplate(h, 'Submitted.md');
      await vi.runAllTimersAsync();
      expect(writes).toHaveBeenCalledTimes(1);
      expect(h.disk()).toEqual(result === 'written' ? h.plugin.settings : previous);
      expect(h.plugin.saved).toEqual(normalizeSettings(own));
      expect(notices.last).toMatch(/cannot be read/);
      return { h, writes };
    }

    /** The callback and its first check see the repaired file. Control the last read before writing. */
    async function retryRead(h: Harness, read: () => unknown) {
      const repair = h.plugin.onExternalSettingsChange();
      vi.spyOn(h.plugin, 'loadData').mockResolvedValueOnce(clone(h.disk())).mockImplementationOnce(async () => read());
      await repair;
    }

    it('retries a failed write after an unreadable readback when the old file returns', async () => {
      const { h, writes } = await failReadback();
      await h.plugin.onExternalSettingsChange();
      expect(dailyOf(h.disk()).template).toBe('Submitted.md');
      expect(h.plugin.saved).toEqual(h.plugin.settings);
      await h.plugin.onExternalSettingsChange();
      expect(writes).toHaveBeenCalledTimes(2);
      expect((await reopen(h)).plugin.settings.builtin.daily.template).toBe('Submitted.md');
    });

    it.each(['deletion', 'external edit', 'unchanged file'])('handles %s after repeated unreadable retries', async (state) => {
      const { h, writes } = await failReadback();
      await retryRead(h, () => undefined);
      await retryRead(h, () => undefined);
      expect(writes).toHaveBeenCalledTimes(1);
      const external = { ...own, extra: 1 };
      if (state === 'deletion') h.setDisk(null);
      if (state === 'external edit') h.setDisk(external);
      await h.plugin.onExternalSettingsChange();
      await h.plugin.onExternalSettingsChange();
      if (state === 'unchanged file') {
        expect(dailyOf(h.disk()).template).toBe('Submitted.md');
        expect(writes).toHaveBeenCalledTimes(2);
      } else {
        expect(h.disk()).toEqual(state === 'deletion' ? null : external);
        expect(writes).toHaveBeenCalledTimes(1);
      }
    });

    it('respects a deletion on the last read and allows an explicit save to recreate the file', async () => {
      const { h, writes } = await failReadback();
      await retryRead(h, () => {
        h.setDisk(null);
        return null;
      });
      await h.plugin.onExternalSettingsChange();
      expect(h.disk()).toBeNull();
      expect(writes).toHaveBeenCalledTimes(1);
      await h.plugin.saveSettings();
      expect(dailyOf(h.disk()).template).toBe('Submitted.md');
      expect(writes).toHaveBeenCalledTimes(2);
    });

    it.each([null, own])('does not retry a failed create over %j', async (data) => {
      const { h, writes } = await failReadback('unchanged', null);
      h.setDisk(data);
      await h.plugin.onExternalSettingsChange();
      expect(h.disk()).toEqual(data);
      expect(writes).toHaveBeenCalledTimes(1);
    });

    it.each([null, { ...own, extra: 1 }])('drops the retry when a concurrent callback saw %j', async (data) => {
      const { h, writes } = await failReadback();
      let change: Promise<void> | undefined;
      await retryRead(h, () => {
        h.setDisk(data);
        change = h.plugin.onExternalSettingsChange();
        h.setDisk(own);
        return undefined;
      });
      expect(change).toBeDefined();
      await change;
      expect(h.disk()).toEqual(own);
      expect(writes).toHaveBeenCalledTimes(1);
    });

    it('confirms a successful first write without repeating it', async () => {
      const { h, writes } = await failReadback('written');
      await h.plugin.onExternalSettingsChange();
      expect(writes).toHaveBeenCalledTimes(1);
      expect(h.plugin.saved.builtin.daily.template).toBe('Submitted.md');
    });

    it('accepts a different external version after a failed write and readback', async () => {
      const { h, writes } = await failReadback();
      const synced = { builtin: { daily: { template: 'Synced.md' } }, extra: 1 };
      h.setDisk(synced);
      await h.plugin.onExternalSettingsChange();
      expect(h.plugin.settings).toEqual(normalizeSettings(synced));
      expect(h.disk()).toEqual(synced);
      expect(writes).toHaveBeenCalledTimes(1);
    });

    it.each(['readable', 'unreadable'])('forgets a superseded submission while the file is %s', async (state) => {
      const { h, writes } = await failReadback();
      setTemplate(h, 'New');
      if (state === 'unreadable') h.setDisk(undefined);
      await h.plugin.onExternalSettingsChange();
      setTemplate(h, 'Submitted.md');
      h.setDisk(own);
      await h.plugin.onExternalSettingsChange();
      expect(writes).toHaveBeenCalledTimes(1);
      setTemplate(h, 'New.md');
      await vi.runAllTimersAsync();
      expect(writes).toHaveBeenCalledTimes(2);
      expect(dailyOf(h.disk()).template).toBe('New.md');
    });

    it.each([own, undefined])('leaves typing during the retry read to the typing delay when it returns %j', async (data) => {
      const { h, writes } = await failReadback();
      await retryRead(h, () => {
        setTemplate(h, 'New');
        return data;
      });
      expect(h.plugin.settings.builtin.daily.template).toBe('New');
      setTemplate(h, 'Submitted.md');
      await h.plugin.onExternalSettingsChange();
      expect(writes).toHaveBeenCalledTimes(1);
      setTemplate(h, 'New.md');
      await vi.runAllTimersAsync();
      expect(dailyOf(h.disk()).template).toBe('New.md');
    });

    it('retries only the newest submission when both edits waited for readback', async () => {
      const { h, writes } = await failReadback();
      h.setDisk(undefined);
      setTemplate(h, 'Second.md');
      await vi.runAllTimersAsync();
      expect(writes).toHaveBeenCalledTimes(1);
      h.setDisk(own);
      await h.plugin.onExternalSettingsChange();
      expect(writes).toHaveBeenCalledTimes(2);
      expect(dailyOf(h.disk()).template).toBe('Second.md');
    });

    it('does not retry the submitted edit after unload', async () => {
      const { h, writes } = await failReadback();
      const reload = h.plugin.onExternalSettingsChange();
      h.plugin.unload();
      await reload;
      await vi.runAllTimersAsync();
      expect(writes).toHaveBeenCalledTimes(1);
      expect(h.disk()).toEqual(own);
    });

    it('keeps a second edit blocked while the first write still awaits readback', async () => {
      const { h, finish } = await startDelayedSave();
      const unreadable = vi.spyOn(h.plugin, 'loadData').mockResolvedValue(undefined);
      finish();
      setTemplate(h, 'Second.md');
      await vi.runAllTimersAsync();
      expect(h.saves).toHaveLength(1);
      unreadable.mockRestore();
      await h.plugin.onExternalSettingsChange();
      expect(dailyOf(h.disk()).template).toBe('Second.md');
      expect(h.plugin.settings).toEqual(normalizeSettings(h.disk()));
    });

    it('writes the kept settings after the file was deleted', async () => {
      const h = await open(own);
      h.setDisk(undefined);
      await h.plugin.onExternalSettingsChange();
      h.setDisk(null);
      flip(toggleOf(h.el, 'Templates', 'Use templates from other plugins'));
      await vi.runAllTimersAsync();
      expect(normalizeSettings(h.disk())).toEqual({ ...normalizeSettings(own), useDetectedTemplates: true });
    });

    it('creates no notes and writes nothing when it is unreadable at startup', async () => {
      const h = await open({}, { unreadable: true });
      expect(notices.last).toMatch(/cannot be read/);
      expect(h.plugin.settings.createMissing).toBe(false);
      setTemplate(h, 'Edited.md');
      await vi.runAllTimersAsync();
      expect(notices.last).toMatch(/could not be saved/);
      expect(h.saves).toHaveLength(0);
      expect(h.disk()).toBeUndefined();
      h.setDisk({ builtin: { daily: { template: 'Own.md' } } });
      await h.plugin.onExternalSettingsChange();
      expect(h.plugin.settings).toEqual(normalizeSettings(h.disk()));
      expect(h.plugin.settings.createMissing).toBe(true);
      expect(h.saves).toHaveLength(0);
    });

    it.each([['a list', []], ['text', 'settings'], ['a number', 1]])('treats %s as unreadable', async (_name, data) => {
      const h = await open(own);
      h.setDisk(data);
      await h.plugin.onExternalSettingsChange();
      expect(notices.last).toMatch(/cannot be read/);
      expect(h.plugin.settings).toEqual(normalizeSettings(own));
    });
  });

  it('rebinds the open tab after a sync reload', async () => {
    const h = await open({ builtin: { daily: { template: 'Old.md' } } });
    h.setDisk({ builtin: { daily: { template: 'Synced.md', format: 'YYYY-MM-DD' } } });
    await h.plugin.onExternalSettingsChange();
    expect(h.saves).toHaveLength(0);
    expect(input(h.el, 'Daily notes', 'Template').value).toBe('Synced.md');
    replace(input(h.el, 'Weekly notes', 'Template'), 'W.md');
    const saved = (await reopen(h)).plugin.settings;
    expect(saved.builtin.daily).toMatchObject({ template: 'Synced.md', format: 'YYYY-MM-DD' });
    expect(saved.builtin.weekly.template).toBe('W.md');
  });

  it('drops a queued write from before a sync reload', async () => {
    const pending: (() => void)[] = [];
    const h = await open({}, { saveData: (d, write) => new Promise((resolve) => pending.push(() => { write(d); resolve(); })) });
    flip(toggleOf(h.el, 'Arrows', 'Create missing notes'));
    flip(toggleOf(h.el, 'Templates', 'Run template commands directly'));
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(1);
    const reload = h.plugin.onExternalSettingsChange();
    pending.shift()!();
    h.setDisk({ builtin: { daily: { template: 'Synced.md' } } });
    await vi.runAllTimersAsync();
    await reload;
    expect(h.saves).toHaveLength(1);
    expect(h.disk()).toEqual({ builtin: { daily: { template: 'Synced.md' } } });
    expect(h.plugin.settings.runTemplaterDirect).toBe(false);
    expect(input(h.el, 'Daily notes', 'Template').value).toBe('Synced.md');
  });

  it('does not write old settings while a sync reload is pending, and keeps the draft', async () => {
    const h = await open({ builtin: { daily: { template: 'Old.md' } } });
    button(h.el, 'Add custom kind').click();
    typeInto(input(h.el, 'New kind', 'Name'), 'Season');
    const synced = { builtin: { daily: { template: 'Synced.md' } } };
    h.setDisk(synced);
    let finish = (): void => undefined;
    vi.spyOn(h.plugin, 'loadData').mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve(clone(h.disk()));
    }));
    const reload = h.plugin.onExternalSettingsChange();
    await vi.advanceTimersByTimeAsync(0);
    flip(toggleOf(h.el, 'Arrows', 'Create missing notes'));
    replace(input(h.el, 'Daily notes', 'Format'), 'YYYY');
    button(h.el, 'Create kind').click();
    await vi.runAllTimersAsync();
    replace(input(h.el, 'Daily notes', 'Format'), 'YYYY-MM');
    finish();
    await reload;
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    expect(h.disk()).toEqual(synced);
    expect(h.plugin.settings.builtin.daily).toMatchObject({ template: 'Synced.md', format: '' });

    button(h.el, 'Create kind').click();
    await vi.runAllTimersAsync();
    const saved = normalizeSettings(h.disk());
    expect(saved.custom.map((c) => c.id)).toEqual(['season']);
    expect(saved.builtin.daily.template).toBe('Synced.md');
  });

  it('uses the latest of two overlapping sync reloads', async () => {
    const h = await open();
    const finish: (() => void)[] = [];
    vi.spyOn(h.plugin, 'loadData').mockImplementation(() => {
      const data = clone(h.disk());
      return new Promise((resolve) => finish.push(() => resolve(data)));
    });
    h.setDisk({ builtin: { daily: { template: 'Older.md' } } });
    const first = h.plugin.onExternalSettingsChange();
    h.setDisk({ builtin: { daily: { template: 'New.md' } } });
    const second = h.plugin.onExternalSettingsChange();
    finish[1]!();
    await vi.advanceTimersByTimeAsync(0);
    finish[0]!();
    await vi.advanceTimersByTimeAsync(0);
    for (const done of finish.slice(2)) done();
    await Promise.all([first, second]);
    expect(h.plugin.settings.builtin.daily.template).toBe('New.md');
  });
});

describe('custom kinds', () => {
  it('keeps a draft out of settings and navigation until its name is confirmed', async () => {
    const h = await open();
    button(h.el, 'Add custom kind').click();
    typeInto(input(h.el, 'New kind', 'Name'), 'Sea');
    replace(input(h.el, 'New kind', 'Format'), 'YYYY-MM');
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    expect(h.plugin.effectiveKinds().map((k) => k.id)).not.toContain('sea');
    expect(desc(h.el, 'New kind', 'Name')).toMatch(/assigned when you create/);
    typeInto(input(h.el, 'New kind', 'Name'), 'son');
    button(h.el, 'Create kind').click();
    await vi.runAllTimersAsync();
    expect(h.plugin.effectiveKinds().find((k) => k.id === 'season')).toMatchObject({ name: 'Season', format: 'YYYY-MM' });
    expect(desc(h.el, 'Season', 'Name')).toContain('[!periodic|season]');
  });

  it('does not create a kind without a name', async () => {
    const h = await open();
    button(h.el, 'Add custom kind').click();
    button(h.el, 'Create kind').click();
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    expect(problem(h.el, 'New kind')).toMatch(/name/i);
  });

  it('confirms a named draft when the tab closes', async () => {
    const h = await open({ custom: [SEASON] });
    button(h.el, 'Add custom kind').click();
    typeInto(input(h.el, 'New kind', 'Name'), 'Season');
    const saved = (await reopen(h)).plugin.settings;
    expect(saved.custom.map((c) => c.id)).toEqual(['season', 'season-2']);
  });

  it('deletes a draft without saving', async () => {
    const h = await open({ custom: [SEASON] });
    button(h.el, 'Add custom kind').click();
    typeInto(input(h.el, 'New kind', 'Name'), 'Term');
    trash(h.el, 'New kind').click();
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    expect(() => section(h.el, 'New kind')).toThrow();
    const reopened = await reopen(h);
    expect(reopened.plugin.settings.custom.map((c) => c.id)).toEqual(['season']);
    expect(reopened.saves).toHaveLength(0);
  });

  it('keeps the row and its pin when the name is cleared', async () => {
    const h = await open({ custom: [SEASON] });
    replace(input(h.el, 'Season', 'Name'), '');
    await vi.runAllTimersAsync();
    expect(problem(h.el, 'Season')).toMatch(/name is required/i);
    replace(input(h.el, 'Season', 'Format'), 'YY-{label} [S]');
    const saved = (await reopen(h)).plugin.settings;
    expect(saved.custom).toHaveLength(1);
    expect(saved.custom[0]).toMatchObject({ id: 'season', name: 'Season', format: 'YY-{label} [S]' });
  });

  it('restores the saved name when it is deleted character by character', async () => {
    const h = await open({ custom: [SEASON] });
    backspace(input(h.el, 'Season', 'Name'));
    expect(h.plugin.settings.custom[0]?.name).toBe('Season');
    expect((await reopen(h)).plugin.settings.custom[0]).toMatchObject({ id: 'season', name: 'Season' });
  });

  it.each([
    ['Step', 'step', 3, ['0', '-1', '1.5', ''], /whole number of at least 1/],
    ['Anchor month', 'anchorMonth', 12, ['0', '13', '2.5', ''], /whole number from 1 to 12/],
  ] as const)('accepts only a valid %s', async (name, key, savedValue, invalid, message) => {
    const h = await open({ custom: [SEASON] });
    for (const text of invalid) {
      replace(numberInput(h.el, 'Season', name), '2');
      expect(h.plugin.settings.custom[0]?.[key]).toBe(2);
      replace(numberInput(h.el, 'Season', name), text);
      expect(h.plugin.settings.custom[0]?.[key]).toBe(savedValue);
      expect(problem(h.el, 'Season')).toMatch(message);
    }
    await vi.runAllTimersAsync();
    expect(normalizeSettings(h.disk()).custom[0]?.[key]).toBe(savedValue);
    replace(numberInput(h.el, 'Season', name), '6');
    expect(problem(h.el, 'Season')).not.toMatch(message);
    expect((await reopen(h)).plugin.settings.custom[0]?.[key]).toBe(6);
  });

  it('does not create a draft while a number is invalid', async () => {
    const h = await open();
    button(h.el, 'Add custom kind').click();
    typeInto(input(h.el, 'New kind', 'Name'), 'Season');
    replace(input(h.el, 'New kind', 'Format'), 'YYYY-MM');
    replace(numberInput(h.el, 'New kind', 'Step'), '0');
    button(h.el, 'Create kind').click();
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    expect(problem(h.el, 'New kind')).toMatch(/whole number of at least 1/);
    replace(numberInput(h.el, 'New kind', 'Step'), '3');
    button(h.el, 'Create kind').click();
    expect((await reopen(h)).plugin.settings.custom[0]).toMatchObject({ id: 'season', step: 3 });
  });

  it.each([
    ['Step', 'step', '0'],
    ['Anchor month', 'anchorMonth', '13'],
  ] as const)('keeps an invalid draft %s through close and redraw until corrected', async (name, key, invalid) => {
    const h = await open();
    button(h.el, 'Add custom kind').click();
    replace(input(h.el, 'New kind', 'Name'), 'Season');
    replace(numberInput(h.el, 'New kind', name), invalid);
    h.tab.hide();
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    expect(h.plugin.settings.custom).toEqual([]);
    show(h.tab);
    flip(toggleOf(h.el, 'Templates', 'Use templates from other plugins'));
    expect(numberInput(h.el, 'New kind', name).value).toBe(invalid);
    button(h.el, 'Create kind').click();
    await vi.runAllTimersAsync();
    expect(h.plugin.effectiveKinds().map((k) => k.id)).not.toContain('season');
    expect(normalizeSettings(h.disk()).custom).toEqual([]);
    replace(numberInput(h.el, 'New kind', name), '3');
    expect((await reopen(h)).plugin.settings.custom[0]).toMatchObject({ id: 'season', [key]: 3 });
  });

  it('keeps a deleted draft path out of Create and close until corrected', async () => {
    const h = await open();
    button(h.el, 'Add custom kind').click();
    typeInto(input(h.el, 'New kind', 'Name'), 'Season');
    typeFolder(h.el, 'New kind', 'Seasons');
    backspace(input(h.el, 'New kind', 'Folder path'));
    button(h.el, 'Create kind').click();
    expect(h.plugin.settings.custom).toEqual([]);
    await h.plugin.onExternalSettingsChange();
    expect(problem(h.el, 'New kind')).toMatch(/folder path/i);
    h.tab.hide();
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    expect(h.plugin.effectiveKinds().map((k) => k.id)).not.toContain('season');
    show(h.tab);
    replace(input(h.el, 'New kind', 'Folder path'), 'Periods');
    choose(select(h.el, 'New kind', 'Folder'), 'inherit');
    choose(select(h.el, 'New kind', 'Folder'), 'path');
    expect(input(h.el, 'New kind', 'Folder path').value).toBe('Periods');
    button(h.el, 'Create kind').click();
    expect((await reopen(h)).plugin.settings.custom[0]).toMatchObject({ folderMode: 'path', folder: 'Periods' });
  });

  it('rejects a blank draft path on close and allows another mode', async () => {
    const h = await open();
    button(h.el, 'Add custom kind').click();
    replace(input(h.el, 'New kind', 'Name'), 'Season');
    choose(select(h.el, 'New kind', 'Folder'), 'path');
    h.tab.hide();
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    show(h.tab);
    choose(select(h.el, 'New kind', 'Folder'), 'root');
    expect((await reopen(h)).plugin.settings.custom[0]).toMatchObject({ folderMode: 'root', folder: '' });
  });

  it('edits the remaining row after another is deleted', async () => {
    const h = await open({ custom: [SEASON, { ...SEASON, id: 'term', name: 'Term' }] });
    trash(h.el, 'Season').click();
    await vi.runAllTimersAsync();
    replace(input(h.el, 'Term', 'Labels'), 'A, B, C, D');
    const saved = (await reopen(h)).plugin.settings;
    expect(saved.custom).toEqual([expect.objectContaining({ id: 'term', labels: 'A, B, C, D' })]);
  });

  it('validates custom kinds with validateKind', async () => {
    const h = await open({ custom: [{ ...SEASON, labels: 'Winter, Spring' }] });
    expect(problem(h.el, 'Season')).toMatch(/cover exactly 12 months/);
    replace(input(h.el, 'Season', 'Labels'), 'Winter, Spring, Summer, Fall');
    expect(problem(h.el, 'Season')).toBe('');
  });
});

describe('folders, templates and detection', () => {
  it('keeps the detected folder through a blank path selection, redraw and unrelated saves', async () => {
    const options = { folder: 'Detected' };
    const app = { internalPlugins: { getPluginById: () => ({ enabled: true, instance: { options } }) } };
    const h = await open({}, { app });
    const daily = () => h.plugin.effectiveKinds().find((k) => k.id === 'daily');
    choose(select(h.el, 'Daily notes', 'Folder'), 'path');
    expect(daily()).toMatchObject({ folder: 'Detected', folderSource: 'detected' });
    replace(input(h.el, 'Daily notes', 'Folder path'), '   ');
    await vi.runAllTimersAsync();
    expect(h.saves).toHaveLength(0);
    flip(toggleOf(h.el, 'Templates', 'Use templates from other plugins'));
    await vi.runAllTimersAsync();
    expect(normalizeSettings(h.disk()).builtin.daily.folderMode).toBe('inherit');
    expect(select(h.el, 'Daily notes', 'Folder').value).toBe('path');
    expect(problem(h.el, 'Daily notes')).toMatch(/folder path/i);
    const path = input(h.el, 'Daily notes', 'Folder path');
    replace(path, 'Work');
    expect(daily()).toMatchObject({ folder: 'Work', folderSource: 'explicit' });
    backspace(path);
    expect(daily()).toMatchObject({ folder: 'Detected', folderSource: 'detected' });
    expect((await reopen(h)).plugin.settings.builtin.daily.folderMode).toBe('inherit');
  });

  it('keeps an explicit root until the custom path has a value', async () => {
    const h = await open({ custom: [{ ...SEASON, folderMode: 'root', folder: '' }] });
    choose(select(h.el, 'Season', 'Folder'), 'path');
    replace(input(h.el, 'Season', 'Template'), 'Seasons.md');
    await vi.runAllTimersAsync();
    expect(normalizeSettings(h.disk()).custom[0]).toMatchObject({ folderMode: 'root', template: 'Seasons.md' });
    expect(h.plugin.effectiveKinds().find((k) => k.id === 'season')?.folderSource).toBe('explicit');
    replace(input(h.el, 'Season', 'Folder path'), 'Journal');
    expect((await reopen(h)).plugin.settings.custom[0]).toMatchObject({ folderMode: 'path', folder: 'Journal' });
  });

  it('persists the three folder modes and keeps the saved path', async () => {
    const h = await open({ builtin: { daily: { folderMode: 'path', folder: 'Journal' } } });
    choose(select(h.el, 'Daily notes', 'Folder'), 'root');
    expect(field(h.el, 'Daily notes', 'Folder path')).toBeUndefined();
    let saved = (await reopen(h)).plugin.settings;
    expect(saved.builtin.daily).toMatchObject({ folderMode: 'root', folder: 'Journal' });

    const h2 = await open(h.disk());
    choose(select(h2.el, 'Daily notes', 'Folder'), 'inherit');
    choose(select(h2.el, 'Daily notes', 'Folder'), 'path');
    expect(input(h2.el, 'Daily notes', 'Folder path').value).toBe('Journal');
    saved = (await reopen(h2)).plugin.settings;
    expect(saved.builtin.daily).toMatchObject({ folderMode: 'path', folder: 'Journal' });
  });

  it('requires a nonblank path in path mode', async () => {
    const h = await open({ builtin: { daily: { folderMode: 'path', folder: 'Journal' } } });
    replace(input(h.el, 'Daily notes', 'Folder path'), '  ');
    expect(problem(h.el, 'Daily notes')).toMatch(/folder path/i);
    const saved = (await reopen(h)).plugin.settings;
    expect(saved.builtin.daily.folder).toBe('Journal');
  });

  it('restores the saved path when it is deleted character by character', async () => {
    const h = await open({ builtin: { daily: { folderMode: 'path', folder: 'Journal' } } });
    backspace(input(h.el, 'Daily notes', 'Folder path'));
    expect(problem(h.el, 'Daily notes')).toMatch(/saved path stays/);
    expect(h.plugin.settings.builtin.daily.folder).toBe('Journal');
    expect((await reopen(h)).plugin.settings.builtin.daily.folder).toBe('Journal');
  });

  it('restores the last saved path, not the one from when the tab opened', async () => {
    const h = await open({ builtin: { daily: { folderMode: 'path', folder: 'Journal' } } });
    replace(input(h.el, 'Daily notes', 'Folder path'), 'Diary');
    await vi.runAllTimersAsync();
    backspace(input(h.el, 'Daily notes', 'Folder path'));
    expect((await reopen(h)).plugin.settings.builtin.daily.folder).toBe('Diary');
  });

  it('describes note creation with an optional template', async () => {
    const h = await open();
    expect(desc(h.el, 'Arrows', 'Create missing notes')).toMatch(/empty unless .*template/i);
  });

  it('toggles both opt-ins independently and explains their defaults', async () => {
    const h = await open();
    expect(desc(h.el, 'Templates', 'Use templates from other plugins')).toMatch(/off by default/i);
    expect(desc(h.el, 'Templates', 'Run template commands directly')).toMatch(/off by default/i);
    flip(toggleOf(h.el, 'Templates', 'Use templates from other plugins'));
    let saved = (await reopen(h)).plugin.settings;
    expect([saved.useDetectedTemplates, saved.runTemplaterDirect]).toEqual([true, false]);

    const h2 = await open(h.disk());
    flip(toggleOf(h2.el, 'Templates', 'Run template commands directly'));
    flip(toggleOf(h2.el, 'Templates', 'Use templates from other plugins'));
    saved = (await reopen(h2)).plugin.settings;
    expect([saved.useDetectedTemplates, saved.runTemplaterDirect]).toEqual([false, true]);
  });

  it('shows the provider and the effect of template detection, and keeps typed fields', async () => {
    const options = { folder: 'Journal', format: 'YYYY-MM-DD', template: 'T/daily.md' };
    const app = { internalPlugins: { getPluginById: () => ({ enabled: true, instance: { options } }) } };
    const h = await open({ builtin: { weekly: { format: 'gggg-[W]ww' } } }, { app });
    expect(desc(h.el, 'Daily notes')).toContain('Daily notes');
    expect(desc(h.el, 'Weekly notes')).toMatch(/no other plugin/i);
    expect(desc(h.el, 'Daily notes', 'Folder')).toContain('Journal');
    expect(desc(h.el, 'Daily notes', 'Template')).toMatch(/T\/daily\.md.*ignored/);
    flip(toggleOf(h.el, 'Templates', 'Use templates from other plugins'));
    expect(desc(h.el, 'Daily notes', 'Template')).toMatch(/empty to use T\/daily\.md/);
    expect(input(h.el, 'Daily notes', 'Template').value).toBe('');

    options.folder = 'Other';
    show(h.tab);
    expect(desc(h.el, 'Daily notes', 'Folder')).toContain('Other');
    expect(input(h.el, 'Weekly notes', 'Format').value).toBe('gggg-[W]ww');
  });

  it('validates built-in overrides with validateKind', async () => {
    const h = await open();
    expect(problem(h.el, 'Daily notes')).toBe('');
    replace(input(h.el, 'Daily notes', 'Format'), 'YYYY-MM');
    expect(problem(h.el, 'Daily notes')).toMatch(/round-trip/);
  });
});
