import { setImmediate } from 'node:timers/promises';
import { moment } from 'obsidian';
// Same module as the aliased `obsidian` import at runtime, but typed as the mock (for `Notice.last`).
import { Notice } from './mocks/obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureFolder, openTarget, templateContent, type OpenOptions } from '../src/vault/notes';
import type { App, OpenViewState, TFile } from 'obsidian';
import { builtin } from './fixtures';
import { fakeApp } from './helpers/fakeApp';

const daily = builtin('daily', { template: 'T/daily.md' });
const day = (s: string) => moment(s, 'YYYY-MM-DD', true);
const start = day('2026-03-01');
const notePath = 'P/Daily/2026-03-01.md';
const template = '<% tp.file.title %>';
const target = { status: 'target' as const, path: notePath, kind: daily, start };
const opts: OpenOptions = { target, newLeaf: false, createMissing: true, runTemplaterDirect: false };
const direct = { ...opts, runTemplaterDirect: true };
const native = { ...opts, target: { ...target, kind: { ...daily, template: '' } } };

function withTemplater({ content = template, trigger = false, version = '2.27.0' } = {}) {
  const command = vi.fn<(file: TFile, activeFile: boolean) => Promise<void>>().mockResolvedValue(undefined);
  const loadLocalStorage = vi.fn(() => ({ trigger_on_file_creation: trigger }));
  const vault = fakeApp({ 'T/daily.md': content }, {
    plugins: { getPlugin: () => ({ manifest: { version }, templater: { overwrite_file_commands: command } }) },
    loadLocalStorage,
  });
  return { ...vault, command, loadLocalStorage, directRuns: () => command.mock.calls.length };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('ensureFolder', () => {
  it('creates missing segments only', async () => {
    const { app, folders } = fakeApp({ 'P/x.md': '' });
    await ensureFolder(app as unknown as App, 'P/Daily/2026');
    expect([...folders]).toEqual(['P', 'P/Daily', 'P/Daily/2026']);
    await ensureFolder(app as unknown as App, '');
    expect(folders.size).toBe(3);
  });
});

describe('selected templates', () => {
  it('renders the exact extensionless template with period-relative tokens', async () => {
    const { app, contents } = fakeApp({
      'Elsewhere/daily.md': 'Wrong template',
      'T/daily.md': '# {{title}}\n{{date-1d}}\n{{custom}}',
    });
    const kind = { ...daily, template: 'T/daily' };
    const file = await openTarget(app as unknown as App, { ...opts, target: { ...target, kind } });
    expect(file?.path).toBe(notePath);
    expect(contents.get(notePath)).toBe('# 2026-03-01\n2026-02-28\n{{custom}}');
  });
  it('distinguishes native creation from an explicitly empty template', async () => {
    const { app } = fakeApp({ 'T/daily.md': '' });
    await expect(templateContent(app as unknown as App, { ...target, kind: { ...daily, template: '' } })).resolves.toBeNull();
    await expect(templateContent(app as unknown as App, target)).resolves.toBe('');
  });
  it.each([
    { state: 'on', trigger: true, optIn: true, notice: /trigger is on/i },
    { state: 'unknown', version: '2.27.1', optIn: true, notice: /could not verify/i },
    { state: 'off with no opt-in', optIn: false, notice: null },
  ])('leaves processing to the host when the trigger is $state', async ({ trigger, version, optIn, notice }) => {
    const { app, contents, directRuns } = withTemplater({ trigger, version });
    Notice.last = null;
    await openTarget(app as unknown as App, { ...opts, runTemplaterDirect: optIn });
    expect(directRuns()).toBe(0);
    expect(contents.get(notePath)).toBe(template);
    if (notice) expect(Notice.last).toMatch(notice);
    else expect(Notice.last).toBeNull();
  });
  it('reports absent Templater and preserves the raw commands', async () => {
    const { app, contents } = fakeApp({ 'T/daily.md': template }, { plugins: { getPlugin: () => undefined } });
    Notice.last = null;
    await openTarget(app as unknown as App, direct);
    expect(contents.get(notePath)).toBe(template);
    expect(Notice.last).toMatch(/Templater is unavailable/i);
  });
  it('reports an unavailable command API and preserves the raw commands', async () => {
    const { app, contents } = fakeApp({ 'T/daily.md': template }, {
      plugins: { getPlugin: () => ({ manifest: { version: '2.27.0' } }) },
      loadLocalStorage: () => null,
    });
    Notice.last = null;
    await openTarget(app as unknown as App, direct);
    expect(contents.get(notePath)).toBe(template);
    expect(Notice.last).toMatch(/command API is unavailable/i);
  });
  it('skips direct processing if the trigger becomes enabled during creation', async () => {
    const { app, directRuns, loadLocalStorage } = withTemplater();
    const create = app.vault.create;
    app.vault.create = async (path, content) => {
      loadLocalStorage.mockReturnValue({ trigger_on_file_creation: true });
      return create(path, content);
    };
    Notice.last = null;
    await openTarget(app as unknown as App, direct);
    expect(directRuns()).toBe(0);
    expect(Notice.last).toMatch(/trigger is on/i);
  });
  it('requires the trigger to be off after template reading and folder creation', async () => {
    const { app, directRuns, loadLocalStorage } = withTemplater();
    const createFolder = app.vault.createFolder;
    app.vault.createFolder = async (path) => {
      loadLocalStorage.mockReturnValue({ trigger_on_file_creation: true });
      return createFolder(path);
    };
    const create = app.vault.create;
    app.vault.create = async (path, content) => {
      const file = await create(path, content);
      loadLocalStorage.mockReturnValue({ trigger_on_file_creation: false });
      return file;
    };
    await openTarget(app as unknown as App, direct);
    expect(directRuns()).toBe(0);
  });
  it.each(['Plain text', 'Incomplete command <%'])('skips direct processing for %j', async (content) => {
    const { app, directRuns, loadLocalStorage } = withTemplater({ content });
    Notice.last = null;
    await openTarget(app as unknown as App, direct);
    expect(directRuns()).toBe(0);
    expect(loadLocalStorage).not.toHaveBeenCalled();
    expect(Notice.last).toBeNull();
  });
  it('renders the title from the last segment of the resolved nested path', async () => {
    const { app } = fakeApp({ 'T/daily.md': '{{title}}' });
    const nested = { ...target, path: 'Work/2026/03/2026-03-01.md' };
    await expect(templateContent(app as unknown as App, nested)).resolves.toBe('2026-03-01');
  });
});

describe('openTarget', () => {
  it.each([native, opts])('opens only newly created notes in editing mode for folder templates (%#)', async (options) => {
    const { app } = fakeApp({ 'T/daily.md': '' });
    const openFile = vi.fn<(file: TFile, options?: OpenViewState) => Promise<void>>().mockResolvedValue(undefined);
    app.workspace.getLeaf = () => ({ openFile });
    await openTarget(app as unknown as App, options);
    await openTarget(app as unknown as App, options);
    expect(openFile.mock.calls.map(([, state]) => state)).toEqual([
      { state: { mode: 'source' } }, undefined,
    ]);
  });
  it('opens an existing note, honouring newLeaf', async () => {
    const { app, opened, contents, directRuns, loadLocalStorage } = withTemplater();
    contents.set(notePath, template);
    await openTarget(app as unknown as App, { ...direct, newLeaf: true });
    expect(opened).toEqual([{ path: notePath, newLeaf: true }]);
    expect(directRuns()).toBe(0);
    expect(loadLocalStorage).not.toHaveBeenCalled();
  });
  it('creates then opens a missing note when allowed', async () => {
    const { app, opened, contents } = fakeApp();
    await openTarget(app as unknown as App, native);
    expect(contents.get(notePath)).toBe('');
    expect(opened).toEqual([{ path: notePath, newLeaf: false }]);
  });
  it.each([
    [template, true, false, 1],
    [template, true, true, 0],
    [template, false, false, 0],
    ['Native text', true, false, 0],
  ] as const)('checks native content %j with opt-in %s and trigger %s', async (body, optIn, trigger, calls) => {
    const { app, directRuns, opened } = withTemplater({ trigger });
    app.fileManager.createNewNote = () => app.vault.create(notePath, body);
    await openTarget(app as unknown as App, { ...native, runTemplaterDirect: optIn });
    expect(directRuns()).toBe(calls);
    expect(opened).toEqual([{ path: notePath, newLeaf: false }]);
  });
  it('checks the trigger again after reading native defaults', async () => {
    const { app, directRuns, loadLocalStorage } = withTemplater();
    app.fileManager.createNewNote = () => app.vault.create(notePath, template);
    app.vault.cachedRead = async () => {
      loadLocalStorage.mockReturnValue({ trigger_on_file_creation: true });
      return template;
    };
    await openTarget(app as unknown as App, { ...native, runTemplaterDirect: true });
    expect(loadLocalStorage).toHaveBeenCalledTimes(2);
    expect(directRuns()).toBe(0);
  });
  it('runs the command once for a selected template with verified off and opt-in', async () => {
    const { app, opened, command, directRuns, loadLocalStorage } = withTemplater();
    await openTarget(app as unknown as App, direct);
    expect(directRuns()).toBe(1);
    expect(loadLocalStorage).toHaveBeenCalledTimes(2);
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ path: notePath }), false);
    expect(opened).toEqual([{ path: notePath, newLeaf: false }]);
  });
  it('opens the created file after the direct command moves it', async () => {
    const { app, contents, opened, command } = withTemplater();
    const destination = 'Archive/Moved.md';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    command.mockImplementation(async (file) => {
      contents.delete(file.path);
      contents.set(destination, template);
      file.path = destination;
    });
    const file = await openTarget(app as unknown as App, direct);
    expect(file).toBe(command.mock.calls[0]?.[0]);
    expect(opened).toEqual([{ path: destination, newLeaf: false }]);
    expect(log).not.toHaveBeenCalled();
  });
  it('shares preparation and waits for direct processing even after the file appears', async () => {
    const { app, opened, command, createdPaths } = withTemplater();
    const read = vi.spyOn(app.vault, 'cachedRead');
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let started!: () => void;
    const processing = new Promise<void>((resolve) => { started = resolve; });
    command.mockImplementation(() => { started(); return pending; });
    const first = openTarget(app as unknown as App, direct);
    const second = openTarget(app as unknown as App, direct);
    await processing;
    const third = openTarget(app as unknown as App, direct);
    await setImmediate();
    expect(opened).toEqual([]);
    release();
    await Promise.all([first, second, third]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(createdPaths).toEqual([notePath]);
    expect(command).toHaveBeenCalledTimes(1);
    expect(opened).toHaveLength(3);
  });
  it('skips creation and processing when the note appears during template reading', async () => {
    const { app, contents, command, createdPaths, opened } = withTemplater();
    app.vault.cachedRead = async () => {
      contents.set(notePath, 'Other writer');
      return template;
    };
    await openTarget(app as unknown as App, direct);
    expect(createdPaths).toEqual([]);
    expect(command).not.toHaveBeenCalled();
    expect(opened).toEqual([{ path: notePath, newLeaf: false }]);
  });
  it('reports the rejected create and opens only the exact collision winner', async () => {
    const { app, contents, command, opened } = withTemplater();
    const failure = new Error('Already exists');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const create = vi.spyOn(app.vault, 'create').mockImplementation(async (path) => {
      contents.set(path, 'Other writer');
      contents.set(path.toLowerCase(), 'Other journal');
      throw failure;
    });
    Notice.last = null;
    await openTarget(app as unknown as App, direct);
    expect(contents.get(notePath)).toBe('Other writer');
    expect(create).toHaveBeenCalledTimes(1);
    expect(command).not.toHaveBeenCalled();
    expect(opened).toEqual([{ path: notePath, newLeaf: false }]);
    expect(log).toHaveBeenCalledWith(expect.any(String), notePath, failure);
    expect(Notice.last).toContain(failure.message);
  });
  it('never processes or opens a returned file at another path', async () => {
    const { app, command, opened } = withTemplater();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const create = app.vault.create;
    app.vault.create = (_, data) => create('Elsewhere/2026-03-01.md', data);
    expect(await openTarget(app as unknown as App, direct)).toBeNull();
    expect(command).not.toHaveBeenCalled();
    expect(opened).toEqual([]);
    expect(Notice.last).toContain('Elsewhere/2026-03-01.md');
  });
  it('preserves and opens the note when the direct command rejects', async () => {
    const { app, contents, opened, command } = withTemplater();
    command.mockRejectedValue(new Error('Command failed'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    Notice.last = null;
    await openTarget(app as unknown as App, direct);
    expect(command).toHaveBeenCalledTimes(1);
    expect(contents.get(notePath)).toBe(template);
    expect(opened).toEqual([{ path: notePath, newLeaf: false }]);
    expect(Notice.last).toMatch(/template commands failed/);
    expect(log).toHaveBeenCalledTimes(1);
  });
  it.each([
    { problem: 'missing', file: 'Elsewhere/daily.md', error: /template "T\/daily.md" not found/i },
    { problem: 'unreadable', file: 'T/daily.md', error: /read failed/i },
  ])('reports a $problem selected template without creating any files or folders', async ({ file, error }) => {
    const { app, contents, folders, opened } = fakeApp({ [file]: 'Template content' });
    app.vault.cachedRead = async () => { throw new Error('Read failed'); };
    const existingFolders = [...folders];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Notice.last = null;
    const result = await openTarget(app as unknown as App, opts);
    expect(result).toBeNull();
    expect(Notice.last).toMatch(error);
    expect([...contents]).toEqual([[file, 'Template content']]);
    expect([...folders]).toEqual(existingFolders);
    expect(opened).toEqual([]);
  });
  it('notices instead of creating when disallowed', async () => {
    const { app, opened, contents } = fakeApp();
    Notice.last = null;
    const r = await openTarget(app as unknown as App, { ...opts, createMissing: false });
    expect(r).toBeNull();
    expect(contents.size).toBe(0);
    expect(opened).toEqual([]);
    expect(Notice.last).toBe('2026-03-01 does not exist.');
  });
  it('reports creation failures', async () => {
    const { app, opened } = fakeApp();
    app.vault.create = async () => { throw new Error('disk full'); };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Notice.last = null;
    const r = await openTarget(app as unknown as App, native);
    expect(r).toBeNull();
    expect(opened).toEqual([]);
    expect(Notice.last).toBe('Could not create 2026-03-01: disk full');
  });
});
