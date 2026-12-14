import { normalizePath } from 'obsidian';
import {
  definitionProblem, formatTitle, navigationProblem, parseTitle, pathProblem, shift, startOf, targetPath, type Moment,
} from './math';
import type { PeriodKind } from './types';

export interface Resolved {
  kind: PeriodKind;
  start: Moment;
}

/** Note basename without extension. */
export function basename(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

/** Parent folder of a vault path ('' for the root). */
export function parentFolder(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

/** The kind id pinned by callout metadata: first whitespace-separated token, lowercased. */
export function kindToken(metadata: string | undefined | null): string | undefined {
  const token = (metadata ?? '').trim().split(/\s+/)[0]?.toLowerCase();
  return token || undefined;
}

/** A nested format describes the end of the path, independent of the configured folder. */
export function titleFor(path: string, kind: PeriodKind): string {
  const depth = kind.format.split('/').length;
  const parts = path.split('/');
  if (depth === 1 || parts.length < depth) return basename(path);
  return parts.slice(-depth).join('/').replace(/\.md$/i, '');
}

/** A longer matching prefix wins. Unset folders have no preference, even at the root. */
function folderRank(parent: string, kind: PeriodKind): number {
  if (kind.folderSource === 'unset') return -1;
  const normalized = normalizePath(kind.folder);
  const folder = normalized === '/' ? '' : normalized;
  return !folder || parent === folder || parent.startsWith(`${folder}/`) ? folder.length : -1;
}

export function candidateOrder(path: string, kinds: PeriodKind[]): PeriodKind[] {
  const parent = parentFolder(path);
  return kinds.filter((k) => k.enabled).sort((a, b) => folderRank(parent, b) - folderRank(parent, a));
}

export type DiscoveryFailure =
  | { status: 'unmatched' }
  | { status: 'invalid-pin' }
  | { status: 'invalid-format'; reason: string }
  | { status: 'ambiguous' };

interface Neighbor {
  start: Moment;
  path: string;
}

interface Match extends Resolved {
  status: 'matched';
  matchingKinds: PeriodKind[];
  base: string;
  previous: Neighbor;
  next: Neighbor;
}

type Discovery = Match | DiscoveryFailure;

/** Both directions must be safe and agree across tied matches before callers can offer navigation. */
function checkedPeriod(path: string, kind: PeriodKind, start: Moment, base: string): Discovery {
  const problem = navigationProblem(kind, start);
  if (problem) return { status: 'invalid-format', reason: problem };

  const neighbor = (direction: -1 | 1): Neighbor => {
    const date = shift(kind, start, direction);
    return { start: date, path: targetPath(kind, date, base) };
  };
  const previous = neighbor(-1);
  const next = neighbor(1);
  for (const target of [previous, next]) {
    const reason = pathProblem(target.path);
    if (reason) return { status: 'invalid-format', reason };
    if (target.path.toLowerCase() === path.toLowerCase()) {
      return { status: 'invalid-format', reason: 'The adjacent period would open this same note.' };
    }
  }
  return { status: 'matched', kind, matchingKinds: [kind], start, base, previous, next };
}

function matchTitle(path: string, kind: PeriodKind): Discovery {
  const title = titleFor(path, kind);
  const start = parseTitle(title, kind);
  if (!start) return { status: 'unmatched' };
  const nested = kind.format.includes('/');
  if (nested && formatTitle(kind, start) !== title) return { status: 'unmatched' };
  const base = nested ? path.split('/').slice(0, -title.split('/').length).join('/') : parentFolder(path);
  return checkedPeriod(path, kind, start, base);
}

function samePeriod(a: Match, b: Match): boolean {
  return a.start.isSame(b.start) && a.previous.start.isSame(b.previous.start) && a.next.start.isSame(b.next.start)
    && a.previous.path === b.previous.path && a.next.path === b.next.path;
}

function sourcePeriod(path: string, kinds: PeriodKind[]): Discovery {
  const parent = parentFolder(path);
  let best: Match | undefined;
  for (const kind of candidateOrder(path, kinds)) {
    if (best && folderRank(parent, kind) !== folderRank(parent, best.kind)) break;
    const match = matchTitle(path, kind);
    if (match.status === 'unmatched') continue;
    if (match.status !== 'matched') return match;
    if (!best) best = match;
    else {
      if (!samePeriod(best, match)) return { status: 'ambiguous' };
      best.matchingKinds.push(kind);
    }
  }
  return best ?? { status: 'unmatched' };
}

/** A pin first names the source itself. Only a unique other source can supply a date for projection. */
export function discoverPeriod(path: string, pin: string | undefined, kinds: PeriodKind[], defaultBase: string): Discovery {
  if (pin === undefined) return sourcePeriod(path, kinds);
  const pinned = kinds.find((k) => k.enabled && k.id === pin);
  if (!pinned) return { status: 'invalid-pin' };
  const reason = definitionProblem(pinned);
  if (reason) return { status: 'invalid-format', reason };
  const own = matchTitle(path, pinned);
  if (own.status !== 'unmatched') return own;

  const source = sourcePeriod(path, kinds.filter((k) => k !== pinned));
  if (source.status !== 'matched') return source;
  const folder = pinned.folderSource === 'unset' ? defaultBase : pinned.folder;
  // Keep empty segments intact for pathProblem, including a folder of just "//".
  const base = folder.includes('//') ? folder : folder.replace(/^\/|\/$/g, '');
  return checkedPeriod(path, pinned, startOf(pinned, source.start), base);
}
