import { Keymap, type PaneType } from 'obsidian';
import { NAV_CLASS } from './enhance';

/** What an arrow pointed to when it was rendered. Resolve it again before acting on it. */
export interface NavTarget {
  /** Path of the note the arrow was rendered in. */
  sourcePath: string;
  /** Kind id pinned by the callout, if any. */
  pin?: string;
  direction: -1 | 1;
  kindId: string;
  /** Target period start, `YYYY-MM-DD`. */
  start: string;
  path: string;
  newLeaf: PaneType | boolean;
}

/** The arrow button an event landed on, if any (duck-typed: pop-out windows have their own `Element`). */
export function findNavButton(evt: Event): HTMLElement | null {
  const target = evt.target as { closest?: (selector: string) => HTMLElement | null } | null;
  return typeof target?.closest === 'function' ? target.closest(`.${NAV_CLASS}`) : null;
}

/**
 * Delegated click handler (register once per window document, capture phase, so the callout's
 * fold toggle and the editor's cursor placement never see the click). Returns true when handled.
 */
export function handleNavClick(evt: MouseEvent, run: (target: NavTarget, sourceId: string, button: HTMLElement) => void): boolean {
  const btn = findNavButton(evt);
  if (!btn) return false;
  const sourcePath = btn.getAttribute('data-phc-source');
  const sourceId = btn.parentElement?.getAttribute('data-phc-source-id');
  const dir = btn.getAttribute('data-phc-dir');
  const kindId = btn.getAttribute('data-phc-kind');
  const start = btn.getAttribute('data-phc-start');
  const path = btn.getAttribute('data-phc-target');
  if (!sourcePath || !sourceId || (dir !== 'prev' && dir !== 'next') || !kindId || !start || !path) return false;
  evt.preventDefault();
  evt.stopPropagation();
  // A rename updates the callout first. Its old button must wait for the debounced refresh,
  // even if another note already occupies the former path.
  if (btn.parentElement?.getAttribute('data-phc-source') !== sourcePath) return true;
  run({
    sourcePath,
    pin: btn.getAttribute('data-phc-pin') ?? undefined,
    direction: dir === 'prev' ? -1 : 1,
    kindId,
    start,
    path,
    newLeaf: Keymap.isModEvent(evt),
  }, sourceId, btn);
  return true;
}
