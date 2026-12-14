// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { moment, type App, type MarkdownPostProcessorContext } from 'obsidian';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import PeriodicHeaderCalloutPlugin from '../src/main';
import { fakeApp } from './helpers/fakeApp';
import { Notice } from './mocks/obsidian';

const daily = 'Journal/Work/2026-03-04.md';
const weekly = 'Weeks/2026-W10.md';
const nextDaily = 'Journal/Work/2026-03-05.md';
const settings = { builtin: { daily: { folder: 'Journal' }, weekly: { folder: 'Weeks' } } };
const next = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.phc-next')!;
const clone = (el: HTMLElement) => el.cloneNode(true) as HTMLElement;

beforeAll(() => { moment.locale('en'); });
beforeEach(() => { Notice.last = null; });
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  document.head.replaceChildren();
});

async function journal(leafDocs: Document[] = []) {
  const vault = fakeApp({ [daily]: '', [weekly]: '', 'Journal/2026-03-05.md': '' });
  vault.leafDocs.push(...leafDocs);
  const { app } = vault;
  app.workspace.getActiveFile = () => app.vault.getFileByPath(daily);
  const plugin = new PeriodicHeaderCalloutPlugin(app as unknown as App, {} as never);
  let disk: unknown = settings;
  plugin.loadData = async () => disk;
  plugin.saveData = async (data) => { disk = data; };
  const processors = vi.spyOn(plugin, 'registerMarkdownPostProcessor');
  const commands = vi.spyOn(plugin, 'addCommand');
  await plugin.onload();
  onTestFinished(() => plugin.unload());
  function render(sourcePath = daily, pin?: string, doc = document) {
    const el = document.body.createDiv({ cls: 'callout', attr: { 'data-callout': 'periodic' } });
    if (pin) el.setAttribute('data-callout-metadata', pin);
    void processors.mock.calls[0]![0](el, { sourcePath, addChild: () => {} } as unknown as MarkdownPostProcessorContext);
    const copy = clone(el);
    el.remove();
    doc.body.append(copy);
    return copy;
  }
  function command(id: string, checking: boolean) {
    return commands.mock.calls.find(([cmd]) => cmd.id === id)![0].checkCallback!(checking);
  }
  return { ...vault, plugin, render, command };
}

function delayTemplateRead(app: ReturnType<typeof fakeApp>['app']) {
  const read = app.vault.cachedRead;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const reading = vi.spyOn(app.vault, 'cachedRead').mockImplementation(async (file) => {
    await pending;
    return read(file);
  });
  return { reading, release };
}

describe('visible callouts', () => {
  it('rejects a stale cloned weekly arrow, refreshes it and opens only the new destination on retry', async () => {
    const { plugin, render, opened, createdPaths, app } = await journal();
    const el = render(daily, 'weekly');
    expect(next(el).dataset.phcTarget).toBe('Weeks/2026-W11.md');
    app.workspace.getActiveFile = () => app.vault.getFileByPath(weekly);
    plugin.settings.builtin.weekly.folder = 'Moved';
    next(el).click();
    await setImmediate();
    expect(opened).toEqual([]);
    expect(createdPaths).toEqual([]);
    expect(Notice.last).toBeTruthy();
    expect(next(el).dataset.phcTarget).toBe('Moved/2026-W11.md');
    next(el).click();
    await setImmediate();
    expect(opened).toEqual([{ path: 'Moved/2026-W11.md', newLeaf: false }]);
    expect(createdPaths).toEqual(['Moved/2026-W11.md']);
  });

  it('refreshes both documents after save and sync, including disabled pins', async () => {
    const pop = document.implementation.createHTMLDocument();
    const { plugin, app, render } = await journal();
    app.workspace.trigger('window-open', { doc: pop });
    const copies = [render(daily, 'weekly'), render(daily, 'weekly', pop)];
    plugin.settings.builtin.weekly.folder = 'Moved';
    await plugin.saveSettings();
    for (const el of copies) expect(next(el).dataset.phcTarget).toBe('Moved/2026-W11.md');
    plugin.loadData = async () => ({ builtin: { weekly: { enabled: false } } });
    await plugin.onExternalSettingsChange();
    for (const el of copies) {
      expect(next(el)).toBeNull();
      expect(el.querySelector('.phc-warning')).toBeTruthy();
    }
  });

  it('follows consecutive file and folder renames without changing a sibling prefix', async () => {
    vi.useFakeTimers();
    const { app, contents, render, folders, moveFile } = await journal();
    const renamed = 'Journal/Work/2026-03-07.md';
    const sibling = 'Journal/Workshop/2026-03-04.md';
    contents.set(sibling, '');
    const el = render();
    const other = render(sibling);
    app.vault.trigger('rename', moveFile(daily, renamed), daily);
    folders.add('Archive');
    moveFile(renamed, 'Archive/2026-03-07.md');
    app.vault.trigger('rename', app.vault.getFolderByPath('Archive'), 'Journal/Work');
    await vi.runAllTimersAsync();
    expect(next(el).dataset).toMatchObject({ phcSource: 'Archive/2026-03-07.md', phcTarget: 'Archive/2026-03-08.md' });
    expect(next(other).dataset.phcSource).toBe(sibling);
  });

  it('blocks an old arrow before the rename refresh even when the path is reused', async () => {
    const { app, contents, render, opened, createdPaths, moveFile } = await journal();
    const el = render();
    const moved = 'Journal/Work/2026-03-07.md';
    app.vault.trigger('rename', moveFile(daily, moved), daily);
    contents.set(daily, 'Another note');
    next(el).click();
    await setImmediate();
    expect(opened).toEqual([]);
    expect(createdPaths).toEqual([]);
  });

  it.each(['delete', 'file rename', 'folder rename'])('rejects a detached clone after %s and path reuse', async (event) => {
    const { app, contents, render, opened, createdPaths, moveFile, folders } = await journal();
    const stale = render();
    stale.remove();
    if (event === 'delete') {
      const file = app.vault.getFileByPath(daily);
      contents.delete(daily);
      app.vault.trigger('delete', file);
    } else if (event === 'file rename') {
      app.vault.trigger('rename', moveFile(daily, 'Journal/Work/2026-03-07.md'), daily);
    } else {
      folders.add('Archive');
      moveFile(daily, 'Archive/2026-03-04.md');
      app.vault.trigger('rename', app.vault.getFolderByPath('Archive'), 'Journal/Work');
    }
    contents.set(daily, 'Another note');
    const fresh = render();
    document.body.append(stale);
    next(stale).click();
    await setImmediate();
    expect(createdPaths).toEqual([]);
    expect(opened).toEqual([]);
    expect(next(stale)).toBeNull();
    next(fresh).click();
    await setImmediate();
    expect(createdPaths).toEqual(['Journal/Work/2026-03-05.md']);
    expect(opened).toEqual([{ path: 'Journal/Work/2026-03-05.md', newLeaf: false }]);
  });

  it('removes controls on deletion and rejects a late copy of the deleted source', async () => {
    const { app, contents, render, opened, createdPaths } = await journal();
    const el = render();
    const late = clone(el);
    const file = app.vault.getFileByPath(daily);
    contents.delete(daily);
    app.vault.trigger('delete', file);
    document.body.append(late);
    next(late).click();
    await setImmediate();
    expect(opened).toEqual([]);
    expect(createdPaths).toEqual([]);
    expect(document.querySelector('.phc-nav')).toBeNull();
  });
});

describe('registered commands', () => {
  it.each([
    ['open-next-periodic-note', 'Journal/Work/2026-03-05.md'],
    ['open-previous-periodic-note', 'Journal/Work/2026-03-03.md'],
  ] as const)('uses the active daily journal for %s despite a weekly pin', async (id, path) => {
    const { render, command, opened, createdPaths, addLeaf, activate } = await journal();
    const leaf = addLeaf(document.body.createDiv(), daily);
    activate(leaf);
    expect(next(render(daily, 'weekly')).dataset.phcTarget).toBe('Weeks/2026-W11.md');
    expect(command(id, true)).toBe(true);
    await setImmediate();
    expect(opened).toEqual([]);
    expect(createdPaths).toEqual([]);
    expect(command(id, false)).toBe(true);
    await setImmediate();
    expect(leaf.view.file?.path).toBe(path);
    expect(opened).toEqual([]);
    expect(createdPaths).toEqual([path]);
  });

  it.each([['Search', undefined], ['Outline', daily]])('reuses the tab of the active note while %s has the focus', async (_panel, path) => {
    const { command, opened, addLeaf, activate, activatePanel } = await journal();
    const background = addLeaf(document.body.createDiv(), daily);
    const recent = addLeaf(document.body.createDiv(), daily);
    activate(recent);
    activatePanel(path);
    command('open-next-periodic-note', false);
    await setImmediate();
    expect(recent.view.file?.path).toBe(nextDaily);
    expect(background.view.file?.path).toBe(daily);
    expect(opened).toEqual([]);
  });

  it('finds the tab of the active note when another tab was used last', async () => {
    const { command, opened, addLeaf, activate, activatePanel } = await journal();
    const leaf = addLeaf(document.body.createDiv(), daily);
    activate(addLeaf(document.body.createDiv(), weekly));
    activatePanel();
    command('open-next-periodic-note', false);
    await setImmediate();
    expect(leaf.view.file?.path).toBe(nextDaily);
    expect(opened).toEqual([]);
  });

  it('uses a new tab when only a side panel shows the active note', async () => {
    const { command, opened, addLeaf, activatePanel, leftSplit } = await journal();
    const side = addLeaf(document.body.createDiv(), daily, leftSplit);
    activatePanel();
    command('open-next-periodic-note', false);
    await setImmediate();
    expect(opened).toEqual([{ path: nextDaily, newLeaf: 'tab' }]);
    expect(side.view.file?.path).toBe(daily);
  });

  it('offers an ambiguous command and explains the conflict only when invoked', async () => {
    const { app, plugin, command, opened, createdPaths } = await journal();
    app.workspace.getActiveFile = () => app.vault.getFileByPath(weekly);
    plugin.loadData = async () => ({
      ...settings, custom: [{ name: 'Fortnight', folder: 'Weeks', unit: 'week', step: 2, format: 'gggg-[W]ww' }],
    });
    await plugin.onExternalSettingsChange();
    expect(command('open-next-periodic-note', true)).toBe(true);
    expect(Notice.last).toBeNull();
    command('open-next-periodic-note', false);
    await setImmediate();
    expect(Notice.last).toMatch(/more than one period/i);
    expect(opened).toEqual([]);
    expect(createdPaths).toEqual([]);
  });

  it('refuses a stale active file after deletion', async () => {
    const { app, contents, command, createdPaths } = await journal();
    const old = app.vault.getFileByPath(daily);
    app.workspace.getActiveFile = () => old;
    contents.delete(daily);
    expect(command('open-next-periodic-note', false)).toBe(false);
    await setImmediate();
    expect(createdPaths).toEqual([]);
  });
});

describe('navigation during slow note creation', () => {
  async function slowJournal() {
    const vault = await journal();
    const { app, plugin, contents, addLeaf, activate, render } = vault;
    plugin.settings.builtin.daily.template = 'Templates/Day.md';
    contents.set('Templates/Day.md', '{{title}}');
    const { reading, release } = delayTemplateRead(app);
    const getLeaf = vi.spyOn(app.workspace, 'getLeaf');
    const other = addLeaf(document.body.createDiv(), weekly);
    function tab(doc = document) {
      const container = doc.createElement('div');
      doc.body.append(container);
      const leaf = addLeaf(container, daily);
      leaf.view.containerEl.append(render(daily, undefined, doc));
      return { leaf, button: next(leaf.view.containerEl) };
    }
    activate(other);
    async function finish() {
      expect(reading).toHaveBeenCalledTimes(1);
      expect(getLeaf).not.toHaveBeenCalled();
      expect(vault.opened).toEqual([]);
      release();
      await setImmediate();
    }
    return { ...vault, getLeaf, other, tab, finish };
  }

  it('uses the clicked leaf in a pop-out and keeps it through a source rename', async () => {
    const { app, tab, other, moveFile, finish, opened } = await slowJournal();
    const pop = document.body.createEl('iframe').contentDocument!;
    app.workspace.trigger('window-open', { doc: pop });
    const { leaf, button } = tab(pop);
    button.click();
    moveFile(daily, 'Archive/2026-03-04.md');
    await finish();
    expect(leaf.view.file?.path).toBe(nextDaily);
    expect(other.view.file?.path).toBe(weekly);
    expect(opened).toEqual([]);
  });

  it('captures the active leaf when invoking a command', async () => {
    const { tab, other, activate, command, finish, opened } = await slowJournal();
    const { leaf } = tab();
    activate(leaf);
    expect(command('open-next-periodic-note', false)).toBe(true);
    activate(other);
    await finish();
    expect(leaf.view.file?.path).toBe(nextDaily);
    expect(other.view.file?.path).toBe(weekly);
    expect(opened).toEqual([]);
  });

  it.each(['closed', 'changed', 'replaced', 'pinned'])('opens a new tab when the clicked leaf is %s', async (state) => {
    const { app, contents, leaves, tab, other, finish, opened } = await slowJournal();
    const { leaf, button } = tab();
    button.click();
    if (state === 'closed') leaves.delete(leaf);
    if (state === 'changed') leaf.view.file = other.view.file;
    if (state === 'replaced') {
      contents.delete(daily);
      contents.set(daily, 'Replacement');
      leaf.view.file = app.vault.getFileByPath(daily);
    }
    if (state === 'pinned') leaf.pinned = true;
    const file = leaf.view.file;
    await finish();
    expect(opened).toEqual([{ path: nextDaily, newLeaf: 'tab' }]);
    expect(leaf.view.file).toBe(file);
    expect(other.view.file?.path).toBe(weekly);
  });

  it.each([
    ['tab', { ctrlKey: true }],
    ['split', { ctrlKey: true, altKey: true }],
    ['window', { ctrlKey: true, altKey: true, shiftKey: true }],
  ] as const)('opens a %s for a modifier click', async (newLeaf, keys) => {
    const { tab, other, finish, opened, splits } = await slowJournal();
    const { leaf, button } = tab();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys }));
    await finish();
    expect(opened).toEqual([{ path: nextDaily, newLeaf }]);
    expect(splits).toEqual(newLeaf === 'split' ? [leaf] : []);
    expect(leaf.view.file?.path).toBe(daily);
    expect(other.view.file?.path).toBe(weekly);
  });

  it('uses a new tab if the origin of a split closes during creation', async () => {
    const { tab, leaves, finish, opened, splits } = await slowJournal();
    const { leaf, button } = tab();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true, altKey: true }));
    leaves.delete(leaf);
    await finish();
    expect(opened).toEqual([{ path: nextDaily, newLeaf: 'tab' }]);
    expect(splits).toEqual([]);
  });

  it.each([{}, { ctrlKey: true, altKey: true }])('allocates no leaf when creation fails (%j)', async (keys) => {
    const { app, tab, finish, getLeaf, splits } = await slowJournal();
    const { leaf, button } = tab();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => { error.mockRestore(); });
    vi.spyOn(app.vault, 'create').mockRejectedValue(new Error('Cannot write file'));
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys }));
    await finish();
    expect(Notice.last).toContain('Cannot write file');
    expect(getLeaf).not.toHaveBeenCalled();
    expect(splits).toEqual([]);
    expect(leaf.view.file?.path).toBe(daily);
  });

  it('shares creation across clicks and opens the result in both origin leaves', async () => {
    const { tab, finish, createdPaths, opened } = await slowJournal();
    const first = tab();
    const second = tab();
    first.button.click();
    second.button.click();
    await finish();
    expect(createdPaths).toEqual([nextDaily]);
    expect(first.leaf.view.file?.path).toBe(nextDaily);
    expect(second.leaf.view.file?.path).toBe(nextDaily);
    expect(opened).toEqual([]);
  });
});

describe('templates for equivalent periods', () => {
  async function tiedJournal(dailyTemplate = 'Templates/Day.md', alternateTemplate = 'Templates/Alternate.md') {
    const vault = await journal();
    const { plugin, contents } = vault;
    plugin.loadData = async () => ({
      builtin: { ...settings.builtin, daily: { folder: 'Journal', template: dailyTemplate } },
      custom: [{ name: 'Alternate day', folder: 'Journal', unit: 'day', format: 'YYYY-MM-DD', template: alternateTemplate }],
    });
    await plugin.onExternalSettingsChange();
    contents.set('Templates/Day.md', 'Daily content');
    contents.set('Templates/Alternate.md', 'Alternate content');
    return vault;
  }

  it.each(['open-next-periodic-note', 'open-previous-periodic-note'])('refuses to create through %s when templates differ', async (id) => {
    const { app, command, createdPaths } = await tiedJournal();
    const getLeaf = vi.spyOn(app.workspace, 'getLeaf');
    expect(command(id, true)).toBe(true);
    expect(Notice.last).toBeNull();
    expect(command(id, false)).toBe(true);
    await setImmediate();
    expect(Notice.last).toMatch(/Daily.*Alternate day.*pin.*> \[!periodic\|daily\]/i);
    expect(createdPaths).toEqual([]);
    expect(getLeaf).not.toHaveBeenCalled();
  });

  it('requires a pin when a template competes with native creation', async () => {
    const { render, opened, createdPaths } = await tiedJournal('', 'Templates/Alternate.md');
    const button = next(render());
    expect(button.getAttribute('aria-label')).toMatch(/^Next:.*pin.*\[!periodic\|daily\]/i);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    await setImmediate();
    expect(Notice.last).toContain('Alternate day');
    expect(opened).toEqual([]);
    expect(createdPaths).toEqual([]);
  });

  it('opens an existing target through a command or an unpinned arrow even when templates differ', async () => {
    vi.useFakeTimers();
    const { app, contents, render, command, opened, createdPaths } = await tiedJournal();
    const button = next(render());
    contents.set(nextDaily, 'Existing content');
    app.vault.trigger('create', app.vault.getFileByPath(nextDaily));
    await vi.runAllTimersAsync();
    expect(button.getAttribute('aria-label')).toBe('Next: 2026-03-05');
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    command('open-next-periodic-note', false);
    button.click();
    await setImmediate();
    expect(opened).toEqual([{ path: nextDaily, newLeaf: 'tab' }, { path: nextDaily, newLeaf: false }]);
    expect(contents.get(nextDaily)).toBe('Existing content');
    expect(createdPaths).toEqual([]);
  });

  it('creates through an unpinned command when the effective template paths differ only by .md', async () => {
    const { render, command, contents, createdPaths } = await tiedJournal('Templates/Day', 'Templates/Day.md');
    expect(next(render()).getAttribute('aria-label')).toMatch(/^Create next:/);
    command('open-next-periodic-note', false);
    await setImmediate();
    expect(createdPaths).toEqual([nextDaily]);
    expect(contents.get(nextDaily)).toBe('Daily content');
  });

  it.each(['before', 'during'])('refuses an unpinned click %s a slow pinned creation', async (order) => {
    const { app, contents, opened, render, createdPaths } = await tiedJournal();
    const { reading, release } = delayTemplateRead(app);
    const pinned = next(render(daily, 'alternate-day'));
    const unpinned = next(render());
    expect(pinned.getAttribute('aria-label')).toMatch(/^Create next:/);
    if (order === 'before') unpinned.click();
    pinned.click();
    if (order === 'during') unpinned.click();
    expect(opened).toEqual([]);
    release();
    await setImmediate();
    expect(Notice.last).toContain('Alternate day');
    expect(reading.mock.calls.map(([file]) => file.path)).toEqual(['Templates/Alternate.md']);
    expect(createdPaths).toEqual([nextDaily]);
    expect(contents.get(nextDaily)).toBe('Alternate content');
    expect(opened).toEqual([{ path: nextDaily, newLeaf: false }]);
  });
});

describe('window lifetime', () => {
  it('shows the calendar once the stylesheet arrives in a window, and not after unload', async () => {
    const pop = document.body.createEl('iframe').contentDocument!;
    const { app, plugin, render } = await journal();
    app.workspace.trigger('window-open', { doc: pop });
    function rendered(doc: Document) {
      const el = render(daily, undefined, doc);
      const icon = doc.createElement('div');
      icon.className = 'callout-icon';
      icon.append(doc.createElement('span'));
      el.createDiv({ cls: 'callout-title' }).append(icon);
      return el;
    }
    const addStyle = (doc: Document) => {
      const style = doc.createElement('style');
      style.textContent = readFileSync('styles.css', 'utf8');
      doc.head.append(style);
    };
    const copy = (el: HTMLElement) => el.querySelector('.phc-callout-icon')?.getAttribute('data-icon');
    const main = rendered(document);
    const other = rendered(pop);
    await setImmediate();
    expect([copy(main), copy(other)]).toEqual([undefined, undefined]);
    addStyle(document);
    await setImmediate();
    expect([copy(main), copy(other)]).toEqual(['lucide-calendar-days', undefined]);
    addStyle(pop);
    await setImmediate();
    expect(copy(other)).toBe('lucide-calendar-days');
    plugin.unload();
    addStyle(document);
    await setImmediate();
    expect([copy(main), copy(other)]).toEqual([undefined, undefined]);
  });

  it('handles a modifier-click once in a restored pop-out with multiple leaves', async () => {
    const frame = document.body.createEl('iframe');
    const pop = frame.contentDocument!;
    const { app, render, opened } = await journal([document, pop, pop]);
    const el = render(daily, undefined, pop);
    const click = () => next(el).dispatchEvent(new pop.defaultView!.MouseEvent('click', { bubbles: true, ctrlKey: true }));
    el.addEventListener('click', (evt) => evt.stopPropagation());
    click();
    await setImmediate();
    expect(opened).toEqual([{ path: 'Journal/Work/2026-03-05.md', newLeaf: 'tab' }]);
    app.workspace.trigger('window-open', { doc: pop });
    click();
    await setImmediate();
    expect(opened).toHaveLength(2);
  });

  it('stops handling clicks and clears arrows and styles on close and unload', async () => {
    const pop = document.implementation.createHTMLDocument();
    const { app, render, opened, plugin } = await journal();
    app.workspace.trigger('window-open', { doc: pop });
    const el = render(daily, undefined, pop);
    const main = render();
    const late = clone(el);
    next(el).click();
    await setImmediate();
    expect(opened).toHaveLength(1);
    app.workspace.trigger('window-close', { doc: pop });
    expect(next(el)).toBeNull();
    expect(pop.body.style.getPropertyValue('--phc-emoji-next')).toBe('');
    pop.body.append(late);
    next(late).click();
    plugin.unload();
    expect(next(main)).toBeNull();
    document.body.append(late);
    next(late).click();
    await setImmediate();
    expect(opened).toHaveLength(1);
  });
});
