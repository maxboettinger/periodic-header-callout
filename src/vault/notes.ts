import { FileView, Notice, normalizePath, type App, type PaneType, type TFile, type WorkspaceLeaf } from 'obsidian';
import { basename, parentFolder } from '../period/discover';
import { templateConflictMessage, templatePath, type StepTarget } from '../period/resolve';
import { createAtPath, parentForCreation } from './create';
import { renderTemplate } from './template';
import { applyTemplater, hasTemplaterSyntax, templaterTrigger } from './templater';

export interface NavigationOrigin {
  leaf: WorkspaceLeaf;
  file: TFile | null;
}

export interface OpenOptions {
  target: StepTarget;
  /** Open in a new tab/split/window (modifier-click), as `Keymap.isModEvent` reports it. */
  newLeaf: PaneType | boolean;
  /** Leaf and file captured before looking up or creating the target. */
  origin?: NavigationOrigin;
  /** Create the note when it does not exist yet. */
  createMissing: boolean;
  /** Run Templater directly when its local new-file trigger is verified off. */
  runTemplaterDirect: boolean;
}

/** Create every missing segment of a folder path (no-op for the vault root). */
export async function ensureFolder(app: App, folder: string): Promise<void> {
  const path = normalizePath(folder);
  if (!path || path === '/') return;
  const parts = path.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const partial = parts.slice(0, i).join('/');
    if (app.vault.getFolderByPath(partial)?.path === partial) continue;
    parentForCreation(app, partial);
    try {
      await app.vault.createFolder(partial);
    } catch (error) {
      if (app.vault.getFolderByPath(partial)?.path !== partial) throw error;
    }
  }
}

/** Read and render the selected template, or return null for native creation. */
export async function templateContent(app: App, target: StepTarget): Promise<string | null> {
  const template = target.kind.template;
  const path = templatePath(template);
  if (path === null) return null;
  const templateFile = app.vault.getFileByPath(path);
  if (!templateFile) throw new Error(`Template "${template}" not found.`);
  return renderTemplate(await app.vault.cachedRead(templateFile), target.start, basename(target.path));
}

const DIRECT_SKIP_REASON = {
  absent: 'Templater is unavailable.',
  on: "Templater's new-file trigger is on.",
  unknown: "Could not verify Templater's new-file trigger.",
};

interface NoteToOpen {
  created: boolean;
  file: TFile;
  path: string;
}

function exactFile(app: App, path: string): TFile | null {
  const file = app.vault.getFileByPath(path);
  return file?.path === path ? file : null;
}

async function findOrCreate(app: App, { target, createMissing, runTemplaterDirect }: OpenOptions): Promise<NoteToOpen | null> {
  const { path } = target;
  const existing = exactFile(app, path);
  if (existing) return { file: existing, path, created: false };
  if (!createMissing) {
    new Notice(`${basename(path)} does not exist.`);
    return null;
  }

  const content = await templateContent(app, target);
  await ensureFolder(app, parentFolder(path));
  // A native call on an occupied path creates a numbered sibling.
  const concurrent = exactFile(app, path);
  if (concurrent) return { file: concurrent, path, created: false };

  const triggerBefore = runTemplaterDirect && (content === null || hasTemplaterSyntax(content))
    ? templaterTrigger(app) : undefined;
  let file: TFile;
  try {
    file = await createAtPath(app, path, content);
  } catch (error) {
    const winner = exactFile(app, path);
    if (!winner) throw error;
    reportFailure('create', path, error);
    return { file: winner, path, created: false };
  }
  if (file.path !== path) throw new Error(`Obsidian created "${file.path}" instead of "${path}".`);
  const created = { file, path, created: true };
  if (triggerBefore === undefined) return created;

  try {
    // Obsidian supplies native template content only when creation resolves.
    if (content === null && !hasTemplaterSyntax(await app.vault.cachedRead(file))) return created;
    if (file.path !== path) return created;
    const trigger = triggerBefore === 'off' ? templaterTrigger(app) : triggerBefore;
    if (trigger !== 'off') {
      new Notice(`Periodic header callout: ${DIRECT_SKIP_REASON[trigger]}`);
      return created;
    }
    if (!await applyTemplater(app, file)) {
      new Notice('Templater command API is unavailable.');
      return created;
    }
  } catch (error) {
    console.error('periodic-header-callout: Templater failed on the new note', error);
    new Notice('Periodic header callout: template commands failed on the new note. See the console.');
  }
  // Template commands can move the same file that passed the creation guard.
  return { ...created, path: file.path };
}

function reportFailure(action: 'create' | 'open', path: string, error: unknown): null {
  console.error(`periodic-header-callout: could not ${action} note`, path, error);
  new Notice(`Could not ${action} ${basename(path)}: ${error instanceof Error ? error.message : String(error)}`);
  return null;
}

const pending = new WeakMap<App, Map<string, Promise<NoteToOpen | null>>>();

function destinationLeaf({ workspace }: App, { newLeaf, origin }: OpenOptions): WorkspaceLeaf {
  if (!origin || (newLeaf && newLeaf !== 'split')) return workspace.getLeaf(newLeaf);

  const { leaf, file } = origin;
  let attached = false;
  workspace.iterateAllLeaves((candidate) => { if (candidate === leaf) attached = true; });
  if (!attached) return workspace.getLeaf('tab');
  if (newLeaf === 'split') return workspace.createLeafBySplit(leaf);
  if (file && leaf.view instanceof FileView && leaf.view.file === file && !leaf.getViewState().pinned) return leaf;
  return workspace.getLeaf('tab');
}

/** Share lookup through processing. Each caller chooses its destination leaf afterward. */
export async function openTarget(app: App, opts: OpenOptions): Promise<TFile | null> {
  const path = normalizePath(opts.target.path);
  const conflict = templateConflictMessage(opts.target);
  // Refuse this request without joining or blocking a pinned request to create the same note.
  if (conflict && !exactFile(app, path)) {
    new Notice(conflict);
    return null;
  }
  let operations = pending.get(app);
  if (!operations) {
    operations = new Map();
    pending.set(app, operations);
  }
  let operation = operations.get(path);
  if (!operation) {
    operation = findOrCreate(app, { ...opts, target: { ...opts.target, path } })
      .catch((error: unknown) => reportFailure('create', path, error))
      .finally(() => operations.delete(path));
    operations.set(path, operation);
  }

  const note = await operation;
  if (!note) return null;
  const { file } = note;
  try {
    if (file.path !== note.path) throw new Error(`The note is now at "${file.path}".`);
    // Match Obsidian's new-link behavior. In Reading view, Templater can fill
    // the hidden editor without saving the folder template to disk.
    const options = note.created ? { state: { mode: 'source' } } : undefined;
    await destinationLeaf(app, opts).openFile(file, options);
    return file;
  } catch (error) {
    return reportFailure('open', path, error);
  }
}
