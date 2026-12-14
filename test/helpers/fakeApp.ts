import { EventEmitter } from 'node:events';
import { TFile, TFolder, type PaneType } from 'obsidian';
import { FileView, View } from '../mocks/obsidian';

function events() {
  const emitter = new EventEmitter();
  return {
    on(name: string, callback: (...args: unknown[]) => void) {
      emitter.on(name, callback);
      return { off: () => emitter.off(name, callback) };
    },
    trigger: (name: string, ...args: unknown[]) => emitter.emit(name, ...args),
  };
}

/** A minimal in-memory stand-in for Obsidian's vault and workspace. */
export function fakeApp(files: Record<string, string> = {}, extras: Record<string, unknown> = {}) {
  // Obsidian keeps the same TFile on rename. A replacement at a deleted path gets a new one.
  const identities = new Map<string, TFile>();
  const contents = new class extends Map<string, string> {
    override delete(path: string) {
      identities.delete(path);
      return super.delete(path);
    }
  }(Object.entries(files));
  const folders = new Set<string>();
  for (const p of contents.keys()) {
    const parts = p.split('/');
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'));
  }
  const fileOf = (path: string): TFile => {
    const f = identities.get(path) ?? new TFile();
    identities.set(path, f);
    f.path = path;
    f.name = path.split('/').pop() ?? path;
    f.basename = f.name.replace(/\.md$/, '');
    return f;
  };
  function moveFile(from: string, to: string) {
    const file = fileOf(from);
    contents.set(to, contents.get(from)!);
    contents.delete(from);
    identities.set(to, file);
    return fileOf(to);
  }
  const folderOf = (path: string): TFolder => {
    const folder = Object.assign(new TFolder(), { path, name: path.slice(path.lastIndexOf('/') + 1) });
    const prefix = path === '/' ? '' : `${path}/`;
    const isChild = (candidate: string) => candidate.startsWith(prefix) && !candidate.slice(prefix.length).includes('/');
    Object.defineProperty(folder, 'children', {
      get: () => [
        ...[...folders].filter(isChild).map(folderOf),
        ...[...contents.keys()].filter(isChild).map(fileOf),
      ],
    });
    return folder;
  };
  const root = folderOf('/');
  const opened: { path: string; newLeaf: PaneType | boolean }[] = [];
  const createdPaths: string[] = [];
  const fileManager: {
    getNewFileParent(sourcePath: string, newFilePath?: string): TFolder;
    createNewNote?(options: { parent: TFolder; name: string }): Promise<TFile>;
  } = { getNewFileParent: () => root };
  const leafDocs: Document[] = [];
  const rootSplit = {};
  const leftSplit = {};
  class FakeLeaf {
    readonly view: FileView & { leaf: FakeLeaf };
    pinned = false;
    constructor(containerEl: HTMLElement, file: TFile | null, private readonly root = rootSplit) {
      this.view = Object.assign(new FileView(containerEl, file), { leaf: this });
    }
    getRoot() { return this.root; }
    getContainer() { return { doc: this.view.containerEl.ownerDocument }; }
    getViewState() { return { pinned: this.pinned }; }
    async openFile(target: TFile): Promise<void> { this.view.file = target; }
  }
  const leaves = new Set<FakeLeaf>();
  const splits: FakeLeaf[] = [];
  let active: View | null = null;
  let recent: FakeLeaf | null = null;
  function addLeaf(containerEl: HTMLElement, path: string, root = rootSplit) {
    const leaf = new FakeLeaf(containerEl, fileOf(path), root);
    leaves.add(leaf);
    return leaf;
  }
  function activate(leaf: FakeLeaf) {
    active = leaf.view;
    if (leaf.getRoot() === rootSplit) recent = leaf;
  }
  /** Focus a side panel that is not a tab for notes, such as Search. Outline also reports the note's file. */
  function activatePanel(path?: string) {
    const el = document.createElement('div');
    active = path === undefined ? new View(el) : Object.assign(addLeaf(el, path, leftSplit).view, { navigation: false });
  }
  const getLeaf = (newLeaf: PaneType | boolean) => ({
    openFile: async (f: TFile): Promise<void> => { opened.push({ path: f.path, newLeaf }); },
  });
  const app = {
    fileManager,
    vault: {
      ...events(),
      getRoot: () => root,
      getFileByPath: (p: string): TFile | null => (contents.has(p) ? fileOf(p) : null),
      getFolderByPath: (p: string): TFolder | null => (folders.has(p) ? folderOf(p) : null),
      createFolder: async (p: string): Promise<TFolder> => { folders.add(p); return folderOf(p); },
      create: async (p: string, data: string): Promise<TFile> => {
        createdPaths.push(p);
        if (contents.has(p)) throw new Error('File already exists.');
        contents.set(p, data);
        return fileOf(p);
      },
      cachedRead: async (f: TFile): Promise<string> => contents.get(f.path) ?? '',
    },
    workspace: {
      ...events(),
      layoutReady: true,
      rootSplit,
      leftSplit,
      rightSplit: {},
      getMostRecentLeaf: () => recent,
      iterateAllLeaves(callback: (leaf: FakeLeaf) => void) {
        for (const doc of leafDocs) callback(new FakeLeaf(doc.createElement('div'), null));
        for (const leaf of leaves) callback(leaf);
      },
      getActiveFile: (): TFile | null => null,
      getActiveViewOfType: (type: typeof View) => active instanceof type ? active : null,
      getLeaf,
      createLeafBySplit: (leaf: FakeLeaf) => { splits.push(leaf); return getLeaf('split'); },
    },
    ...extras,
  };
  return { app, contents, folders, opened, createdPaths, leafDocs, leaves, splits, leftSplit, addLeaf, activate, activatePanel, moveFile };
}
