import type { App, TFile, TFolder } from 'obsidian';
import { parentFolder } from '../period/discover';

/** Obsidian 1.16 added this method after the project's pinned typings. */
interface NativeNoteManager {
  createNewNote?(options: { parent: TFolder; name: string }): Promise<TFile>;
}

/** Refuse names Obsidian or the filesystem can treat as occupied. */
export function parentForCreation(app: App, path: string): TFolder {
  const folder = parentFolder(path) || '/';
  const parent = folder === '/' ? app.vault.getRoot() : app.vault.getFolderByPath(folder);
  if (parent?.path !== folder) throw new Error(`Folder "${folder}" not found.`);

  // The native API can add a numeric suffix even for a case-only collision.
  const foldedPath = path.toLowerCase();
  const conflict = parent.children.find((child) => child.path.toLowerCase() === foldedPath);
  if (conflict) throw new Error(`"${path}" conflicts with "${conflict.path}".`);
  return parent;
}

/** The caller prepares the parent and checks the returned path before using the file. */
export async function createAtPath(app: App, path: string, content: string | null): Promise<TFile> {
  const parent = parentForCreation(app, path);
  if (content !== null) return app.vault.create(path, content);
  const manager = app.fileManager as NativeNoteManager;
  if (typeof manager.createNewNote !== 'function') return app.vault.create(path, '');
  return manager.createNewNote({ parent, name: path.slice(path.lastIndexOf('/') + 1) });
}
