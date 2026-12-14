import { setImmediate } from 'node:timers/promises';
import { moment, TFolder, type App } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PeriodicHeaderCalloutPlugin from '../src/main';
import { normalizeSettings } from '../src/settings/model';
import { openTarget, type OpenOptions } from '../src/vault/notes';
import { builtin } from './fixtures';
import { fakeApp } from './helpers/fakeApp';
import { Notice } from './mocks/obsidian';

const work = 'Work/2026-03-05.md';
const opts: OpenOptions = {
  target: { status: 'target', kind: builtin('daily'), start: moment('2026-03-05'), path: work },
  newLeaf: false, createMissing: true, runTemplaterDirect: false,
};

function open(app: ReturnType<typeof fakeApp>['app'], path = work) {
  return openTarget(app as unknown as App, { ...opts, target: { ...opts.target, path } });
}

afterEach(() => {
  vi.restoreAllMocks();
  Notice.last = null;
});

describe('exact note creation', () => {
  it('root creates only the requested note', async () => {
    const { app, contents, folders } = fakeApp();
    await open(app, '2026.md');
    expect([...contents.keys()]).toEqual(['2026.md']);
    expect(folders.size).toBe(0);
  });

  it('double click shares the pending creation across leaves and normalized paths', async () => {
    const { app, opened, createdPaths } = fakeApp();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let started!: () => void;
    const creating = new Promise<void>((resolve) => { started = resolve; });
    const create = app.vault.create;
    app.vault.create = async (path, content) => {
      started();
      await pending;
      return create(path, content);
    };
    const first = open(app, 'Work//2026-03-05.md');
    await creating;
    const second = openTarget(app as unknown as App, { ...opts, newLeaf: 'split' });
    // Let both calls finish any asynchronous preparation while creation is blocked.
    await setImmediate();
    release();
    await Promise.all([first, second]);
    expect(createdPaths).toEqual(['Work/2026-03-05.md']);
    expect(opened).toEqual([{ path: work, newLeaf: false }, { path: work, newLeaf: 'split' }]);
  });

  it('keeps operations separate across apps and releases successful entries', async () => {
    const first = fakeApp();
    const second = fakeApp();
    await Promise.all([open(first.app), open(second.app)]);
    first.contents.delete(work);
    await open(first.app);
    expect(first.createdPaths).toEqual([work, work]);
    expect(second.createdPaths).toEqual([work]);
  });

  it.each([
    ['Work/2026.03.06.md', 'Work', '2026.03.06.md'],
    ['2026.md', '/', '2026.md'],
  ])('passes the parent and Markdown filename to the native API for %s', async (path, folder, name) => {
    const { app, contents, opened } = fakeApp();
    const createNewNote = vi.fn(async () => app.vault.create(path, 'Native marker {{title}}'));
    app.fileManager.createNewNote = createNewNote;
    await open(app, path);
    const parent = folder === '/' ? app.vault.getRoot() : app.vault.getFolderByPath(folder);
    expect(createNewNote).toHaveBeenCalledWith({ parent, name });
    expect(contents.get(path)).toBe('Native marker {{title}}');
    expect(opened).toEqual([{ path, newLeaf: false }]);
  });

  it('bypasses native defaults even for a selected empty template', async () => {
    const { app, contents } = fakeApp({ 'Empty.md': '' });
    const createNewNote = vi.fn(async () => app.vault.create(work, 'Default'));
    app.fileManager.createNewNote = createNewNote;
    const kind = { ...opts.target.kind, template: 'Empty' };
    await openTarget(app as unknown as App, { ...opts, target: { ...opts.target, kind } });
    expect(contents.get(work)).toBe('');
    expect(createNewNote).not.toHaveBeenCalled();
  });

  it.each([
    ['Work/2026-w11.md', 'Work/2026-W11.md'],
    ['2026-w11.md', '2026-W11.md'],
    ['Work/2026-W11.md/child.md', 'Work/2026-W11.md'],
    ['Work/2026-w11.md/child.md', 'Work/2026-W11.md'],
    ['work/Other.md', 'Work/2026-W11.md'],
    ['Work', 'Work/2026-W11.md'],
  ])('blocks creation when %s occupies the path to %s', async (occupied, path) => {
    const { app, contents, folders, opened } = fakeApp({ [occupied]: 'Existing' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const folderPaths = [...folders];
    const native = vi.fn(async () => app.vault.create(path.replace(/\.md$/, ' 1.md'), 'Native'));
    app.fileManager.createNewNote = native;
    const createFolder = vi.spyOn(app.vault, 'createFolder');
    expect(await open(app, path)).toBeNull();
    expect(await open(app, path)).toBeNull();
    expect(native).not.toHaveBeenCalled();
    expect(createFolder).not.toHaveBeenCalled();
    expect([...contents]).toEqual([[occupied, 'Existing']]);
    expect([...folders]).toEqual(folderPaths);
    expect(opened).toEqual([]);
    expect(log).toHaveBeenCalledTimes(2);
    expect(Notice.last).toBeTruthy();
  });

  it('opens the exact existing note even with a case-only sibling', async () => {
    const path = 'Work/2026-W11.md';
    const { app, opened, createdPaths } = fakeApp({ [path]: 'Exact', 'Work/2026-w11.md': 'Other' });
    expect((await open(app, path))?.path).toBe(path);
    expect(opened).toEqual([{ path, newLeaf: false }]);
    expect(createdPaths).toEqual([]);
  });

  it('never retries a rejected native call with blank content and permits a later retry', async () => {
    const { app, createdPaths, opened, contents } = fakeApp({ 'Elsewhere/2026-03-05.md': 'Other' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    app.fileManager.createNewNote = vi.fn(async () => app.vault.create(work, 'Default'))
      .mockRejectedValueOnce(new Error('Native failure'));
    expect(await open(app)).toBeNull();
    expect(Notice.last).toMatch(/native failure/i);
    expect(createdPaths).toEqual([]);
    expect(opened).toEqual([]);
    await open(app);
    expect(contents.get(work)).toBe('Default');
  });

  it('stops when the native host creates a suffix despite a concurrent exact file', async () => {
    const { app, contents, opened } = fakeApp();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    app.fileManager.createNewNote = async () => {
      contents.set(work, 'Other writer');
      return app.vault.create('Work/2026-03-05 1.md', 'Native');
    };
    expect(await open(app)).toBeNull();
    expect(opened).toEqual([]);
    expect(contents.get(work)).toBe('Other writer');
    expect(contents.get('Work/2026-03-05 1.md')).toBe('Native');
    expect(Notice.last).toContain('Work/2026-03-05 1.md');
  });

  it('accepts a concurrent folder and rechecks the note before native creation', async () => {
    const { app, folders, contents, opened } = fakeApp();
    app.vault.createFolder = async (path) => {
      folders.add(path);
      contents.set(work, 'Already here');
      throw new Error('Already exists');
    };
    const native = vi.fn(async () => app.vault.create(work, 'Default'));
    app.fileManager.createNewNote = native;
    await open(app);
    expect(native).not.toHaveBeenCalled();
    expect(opened).toEqual([{ path: work, newLeaf: false }]);
  });

  it('reports a failed folder creation if the folder is still missing', async () => {
    const { app, createdPaths } = fakeApp();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    app.vault.createFolder = async () => { throw new Error('Read only'); };
    expect(await open(app)).toBeNull();
    expect(Notice.last).toMatch(/read only/i);
    expect(createdPaths).toEqual([]);
  });

  it('reports a failed open without changing the note', async () => {
    const { app, contents, createdPaths } = fakeApp({ [work]: 'Existing' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    app.workspace.getLeaf = () => ({ openFile: async () => { throw new Error('Closed pane'); } });
    expect(await open(app)).toBeNull();
    expect(Notice.last).toMatch(/open.*closed pane/i);
    expect(contents.get(work)).toBe('Existing');
    expect(createdPaths).toEqual([]);
  });
});

describe('navigation with a source note', () => {
  const source = 'Journal/Work/2026-03-04.md';
  const path = 'Journal/Work/2026-03-05.md';
  const parent = 'Journal/2026-03-05.md';

  function journal(enabled = true) {
    const vault = fakeApp({ [source]: 'Today', [parent]: 'Parent' });
    vault.app.workspace.getActiveFile = () => vault.app.vault.getFileByPath(source);
    const plugin = new PeriodicHeaderCalloutPlugin(vault.app as unknown as App, {} as never);
    plugin.settings = normalizeSettings({ builtin: { daily: { folder: 'Journal', enabled } } });
    return { ...vault, plugin };
  }

  it.each([
    ['/', '', '2026-04.md'],
    ['Journal/Work', 'Journal/Work', 'Journal/Work/2026-04.md'],
    ['Inbox', 'Inbox', 'Inbox/2026-04.md'],
  ])('resolves an unset monthly pin in %s even with a different active file', (folder, base, expected) => {
    const { app, plugin } = journal();
    app.workspace.getActiveFile = () => app.vault.getFileByPath(parent);
    const getNewFileParent = vi.fn(() => Object.assign(new TFolder(), { path: folder }));
    app.fileManager.getNewFileParent = getNewFileParent;
    expect(plugin.defaultBase(source)).toBe(base);
    expect(plugin.resolveNavigation(source, 'monthly', 1)).toMatchObject({ status: 'target', path: expected });
    expect(getNewFileParent).toHaveBeenCalledWith(source, 'note.md');
  });

  it('checks command availability without writing, then uses the Work path and direct opt-in', async () => {
    const { app, plugin, contents, createdPaths, opened } = journal();
    const command = vi.fn(async () => {});
    Object.assign(app, {
      plugins: { getPlugin: () => ({ manifest: { version: '2.27.0' }, templater: { overwrite_file_commands: command } }) },
      loadLocalStorage: () => ({ trigger_on_file_creation: false }),
    });
    contents.set('Template.md', '<% tp.file.title %>');
    plugin.settings.builtin.daily.template = 'Template';
    plugin.settings.runTemplaterDirect = true;
    expect(plugin['stepFromActive'](1, true)).toBe(true);
    await setImmediate();
    expect(createdPaths).toEqual([]);
    expect(opened).toEqual([]);
    expect(plugin['stepFromActive'](1, false)).toBe(true);
    await vi.waitFor(() => expect(opened).toEqual([{ path, newLeaf: 'tab' }]));
    expect(createdPaths).toEqual([path]);
    expect(command).toHaveBeenCalledTimes(1);
  });

  const arrow = { sourcePath: source, direction: 1 as const, kindId: 'daily', start: '2026-03-05', path, newLeaf: true };
  it('opens the missing Work note and leaves the parent duplicate untouched', async () => {
    const { plugin, opened, contents } = journal();
    await plugin['navigate'](arrow);
    expect(opened).toEqual([{ path, newLeaf: true }]);
    expect(contents.get(parent)).toBe('Parent');
    expect(contents.get(path)).toBe('');
  });

  it.each([
    { ...arrow, path: parent },
    { ...arrow, kindId: 'missing' },
    { ...arrow, start: '2026-03-06' },
  ])('rejects a stale arrow with $kindId, $start and $path', async (stale) => {
    const { plugin, createdPaths, opened } = journal();
    await plugin['navigate'](stale);
    expect(createdPaths).toEqual([]);
    expect(opened).toEqual([]);
    expect(Notice.last).toBeTruthy();
  });

  it('rejects a disabled kind', async () => {
    const { plugin, createdPaths, opened } = journal(false);
    await plugin['navigate'](arrow);
    expect(createdPaths).toEqual([]);
    expect(opened).toEqual([]);
  });
});
