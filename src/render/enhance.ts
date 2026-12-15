import { MarkdownRenderChild, setIcon, setTooltip, type MarkdownPostProcessorContext } from 'obsidian';
import { basename, kindToken, titleFor, type DiscoveryFailure } from '../period/discover';
import { resolveStep, templateConflictMessage, type StepTarget } from '../period/resolve';
import type { PeriodKind } from '../period/types';

export const CALLOUT_TYPE = 'periodic';
/** On every callout that shows arrows or a warning. */
export const ENHANCED_CLASS = 'phc-enhanced';
/** Added to {@link ENHANCED_CLASS} when the callout shows a warning in place of arrows. */
export const WARNED_CLASS = 'phc-warned';
export const NAV_CLASS = 'phc-nav';
export const WARNING_CLASS = 'phc-warning';
/** The plugin's own copy of the title icon. The stylesheet hides the one Obsidian rendered. */
const ICON_CLASS = 'phc-callout-icon';
/** Asks the stylesheet for the calendar. Added only after Obsidian has rendered the theme's icon. */
const CALENDAR_CLASS = 'phc-calendar';
const CALLOUT_SELECTOR = `.callout[data-callout="${CALLOUT_TYPE}"]`;
/** Path of the note a callout was rendered from, so a copy of the callout can be resolved again. */
const SOURCE_ATTR = 'data-phc-source';
const SOURCE_ID_ATTR = 'data-phc-source-id';
const TRACKED_SELECTOR = `${CALLOUT_SELECTOR}[${SOURCE_ATTR}]`;
const ISO = 'YYYY-MM-DD';

export interface NavDeps {
  kinds(): PeriodKind[];
  sourceId(path: string): string | null;
  exists(path: string): boolean;
  /** Folder for a pinned kind that has no folder of its own ('' for the vault root). */
  defaultBase(sourcePath: string): string;
  /** Whether an arrow to a missing note creates it. */
  createMissing(): boolean;
}

export type Direction = 'prev' | 'next';

/** Periodic callouts rendered within `el`, including `el` itself. */
export function findPeriodicCallouts(el: HTMLElement): HTMLElement[] {
  const nested = Array.from(el.querySelectorAll<HTMLElement>(CALLOUT_SELECTOR));
  return el.matches(CALLOUT_SELECTOR) ? [el, ...nested] : nested;
}

function reportFailure(error: unknown): void {
  console.error('periodic-header-callout: could not enhance callout', error);
}

/**
 * Markdown post-processor (Reading view and Live Preview both route callouts through it).
 * Even an unmatched callout can gain arrows on refresh, so it needs detach cleanup.
 */
export function periodicPostProcessor(el: HTMLElement, ctx: MarkdownPostProcessorContext, deps: NavDeps): void {
  for (const callout of findPeriodicCallouts(el)) {
    if (callout.hasAttribute(SOURCE_ATTR)) continue;
    try {
      const id = deps.sourceId(ctx.sourcePath);
      if (!id) continue;
      ctx.addChild(new PeriodicNavChild(callout));
      callout.setAttribute(SOURCE_ATTR, ctx.sourcePath);
      callout.setAttribute(SOURCE_ID_ATTR, id);
      updateCallout(callout, deps);
    } catch (error) {
      reportFailure(error);
    }
  }
}

/** A folder event covers every nested note. A deletion also removes the controls on visible copies. */
export function updateSources(doc: Document, oldPath: string, newPath?: string): void {
  for (const callout of Array.from(doc.querySelectorAll<HTMLElement>(TRACKED_SELECTOR))) {
    const source = callout.getAttribute(SOURCE_ATTR);
    if (!source || (source !== oldPath && !source.startsWith(`${oldPath}/`))) continue;
    if (newPath === undefined) unenhance(callout);
    else callout.setAttribute(SOURCE_ATTR, newPath + source.slice(oldPath.length));
  }
}

/**
 * Resolve every rendered callout again and bring its arrows or warning up to date. Call it
 * after the vault or the settings change. It reads the live DOM, so it reaches Live Preview's
 * clones, and also callouts that showed nothing so far.
 */
export function refreshCallouts(doc: Document, deps: NavDeps): void {
  for (const callout of Array.from(doc.querySelectorAll<HTMLElement>(TRACKED_SELECTOR))) {
    try {
      const id = deps.sourceId(callout.getAttribute(SOURCE_ATTR) ?? '');
      if (!id || id !== callout.getAttribute(SOURCE_ID_ATTR)) {
        unenhance(callout);
        continue;
      }
      updateCallout(callout, deps);
    } catch (error) {
      reportFailure(error);
    }
  }
}

/** Show what the callout's source note and pin resolve to now. Needs only attributes, so clones work too. */
function updateCallout(callout: HTMLElement, deps: NavDeps): void {
  const sourcePath = callout.getAttribute(SOURCE_ATTR) ?? '';
  const pin = kindToken(callout.getAttribute('data-callout-metadata'));
  const kinds = deps.kinds();
  const base = deps.defaultBase(sourcePath);
  const previous = resolveStep(sourcePath, pin, -1, kinds, base);
  const next = resolveStep(sourcePath, pin, 1, kinds, base);
  if (previous.status !== 'target') return showFailure(callout, previous, pin, kinds);
  if (next.status !== 'target') return showFailure(callout, next, pin, kinds);

  ownNodes(callout, WARNING_CLASS).forEach((el) => el.remove());
  updateArrow(callout, 'prev', previous, sourcePath, pin, deps);
  updateArrow(callout, 'next', next, sourcePath, pin, deps);
  setAttributes(callout, { 'data-phc-kind': previous.kind.id });
  mark(callout, true, false);
}

function showFailure(callout: HTMLElement, failure: DiscoveryFailure, pin: string | undefined, kinds: PeriodKind[]): void {
  const text = warningText(failure, pin, kinds);
  ownNodes(callout, NAV_CLASS).forEach((el) => el.remove());
  setAttributes(callout, { 'data-phc-kind': null });
  if (text === null) ownNodes(callout, WARNING_CLASS).forEach((el) => el.remove());
  else updateWarning(callout, text);
  mark(callout, text !== null, text !== null);
}

/** Why a callout has no arrows, or `null` for a note that simply is not periodic. */
function warningText(failure: DiscoveryFailure, pin: string | undefined, kinds: PeriodKind[]): string | null {
  switch (failure.status) {
    case 'unmatched': return null;
    case 'invalid-pin': return kinds.some((k) => k.id === pin)
      ? `Period "${pin}" is disabled. Enable it in the plugin settings or change the pin.`
      : `Unknown period "${pin}". Check the pin in this callout.`;
    case 'invalid-format': return `No arrows for this note. ${failure.reason}`;
    case 'ambiguous': return pin === undefined
      ? 'This note matches more than one period. Pin the one you mean, for example [!periodic|weekly].'
      : `This note matches more than one period, so there is no single date to start "${pin}" from. Give those periods different folders or formats in the plugin settings.`;
  }
}

function updateWarning(callout: HTMLElement, text: string): void {
  let warning = ownNodes(callout, WARNING_CLASS)[0];
  if (!warning) {
    warning = callout.createDiv({ cls: WARNING_CLASS, attr: { role: 'note' } });
    setIcon(warning.createSpan({ cls: 'phc-warning-icon', attr: { 'aria-hidden': 'true' } }), 'lucide-alert-triangle');
    warning.createSpan({ cls: 'phc-warning-text' });
  }
  const textEl = warning.querySelector('.phc-warning-text');
  if (textEl && textEl.textContent !== text) textEl.textContent = text;
}

function arrowLabel(dir: Direction, title: string, exists: boolean, missingReason?: string): string {
  const step = dir === 'prev' ? 'Previous' : 'Next';
  if (exists) return `${step}: ${title}`;
  if (missingReason) return `${step}: ${title} does not exist. ${missingReason}`;
  return `Create ${step.toLowerCase()}: ${title}`;
}

/**
 * Create or update one arrow. Everything the click handler needs travels as data attributes:
 * Live Preview clones rendered callout DOM, and clones keep attributes but not listeners or
 * references. An existing button stays in place, so a refresh keeps its keyboard focus.
 */
function updateArrow(
  callout: HTMLElement, dir: Direction, target: StepTarget, sourcePath: string, pin: string | undefined, deps: NavDeps,
): void {
  const dirClass = dir === 'prev' ? 'phc-prev' : 'phc-next';
  let btn = ownNodes(callout, dirClass)[0];
  if (!btn) {
    btn = callout.createEl('button', { cls: [NAV_CLASS, dirClass], attr: { type: 'button' } });
    setIcon(btn, dir === 'prev' ? 'chevron-left' : 'chevron-right');
    if (dir === 'prev') callout.insertBefore(btn, callout.firstChild);
  }
  const title = basename(target.path);
  const exists = deps.exists(target.path);
  const missingReason = exists ? undefined
    : templateConflictMessage(target) ?? (deps.createMissing() ? undefined : 'Creating missing notes is off.');
  setAttributes(btn, {
    'data-phc-dir': dir,
    'data-phc-source': sourcePath,
    'data-phc-pin': pin ?? null,
    'data-phc-kind': target.kind.id,
    'data-phc-start': target.start.format(ISO),
    'data-phc-target': target.path,
    'data-phc-title': title,
    'data-phc-exists': exists ? '1' : '0',
    // Not `disabled`: the arrow stays focusable and a tap still says why nothing opens.
    'aria-disabled': missingReason ? 'true' : null,
  });
  const label = arrowLabel(dir, titleFor(target.path, target.kind), exists, missingReason);
  if (btn.getAttribute('aria-label') !== label) setTooltip(btn, label);
}

/** Write only what changed, so a refresh of unchanged callouts leaves the DOM alone. */
function setAttributes(el: HTMLElement, attrs: Record<string, string | null>): void {
  for (const [name, value] of Object.entries(attrs)) {
    if (el.getAttribute(name) === value) continue;
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  }
}

/** Only direct children, never those of a nested callout. */
function ownNodes(parent: HTMLElement, cls: string): HTMLElement[] {
  return Array.from(parent.querySelectorAll<HTMLElement>(`:scope > .${cls}`));
}

function mark(callout: HTMLElement, enhanced: boolean, warned: boolean): void {
  if (callout.hasClass(WARNED_CLASS) !== warned) callout.toggleClass(WARNED_CLASS, warned);
  if (callout.hasClass(ENHANCED_CLASS) !== enhanced) callout.toggleClass(ENHANCED_CLASS, enhanced);
  syncTitleLabels(callout, enhanced && !warned);
  syncIcon(callout);
}

/** The icon and spaces can be separate text nodes. Move the link itself so its target and alias survive. */
function syncTitleLabels(callout: HTMLElement, arrows: boolean): void {
  const title = callout.querySelector<HTMLElement>(':scope > .callout-title > .callout-title-inner');
  if (!title) return;
  if (!arrows) {
    for (const label of ownNodes(title, 'phc-label')) label.replaceWith(...Array.from(label.childNodes));
    return;
  }
  for (const link of Array.from(title.querySelectorAll(':scope > a.internal-link'))) {
    let prefix = link.previousSibling;
    while (prefix?.nodeType === Node.TEXT_NODE && !prefix.textContent?.trim()) prefix = prefix.previousSibling;
    if (prefix?.nodeType !== Node.TEXT_NODE) continue;
    const icon = /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D]+\s*$/u.exec(prefix.textContent ?? '');
    if (!icon) continue;

    const range = title.ownerDocument.createRange();
    if (icon.index) range.setStart(prefix, icon.index);
    else range.setStartBefore(prefix);
    // Keep a following slash off a line of its own. Leave the space after it as a break point.
    const suffix = link.nextSibling;
    const slash = suffix?.nodeType === Node.TEXT_NODE && /^\s*\//.exec(suffix.textContent ?? '');
    if (!suffix || !slash) range.setEndAfter(link);
    else if (slash[0] === suffix.textContent) range.setEndAfter(suffix);
    else range.setEnd(suffix, slash[0].length);
    range.surroundContents(title.createSpan({ cls: 'phc-label' }));
  }
}

/** Give callouts their icon that were rendered before the plugin's stylesheet applied in this document. */
export function syncIcons(doc: Document): void {
  for (const callout of Array.from(doc.querySelectorAll<HTMLElement>(TRACKED_SELECTOR))) syncIcon(callout);
}

/** The document can cancel listeners on detached sections without keeping those sections alive. */
const pendingIcons = new WeakMap<Document, Set<WeakRef<() => void>>>();
const stopWaiting = new WeakMap<HTMLElement, () => void>();

/** Try again each time the callout is put on the page, until the plugin's icon rule could be read. */
function syncOnInsertion(callout: HTMLElement): void {
  if (stopWaiting.has(callout)) return;
  const doc = callout.ownerDocument;
  const pending = pendingIcons.get(doc) ?? new Set<WeakRef<() => void>>();
  pendingIcons.set(doc, pending);
  // Obsidian registered its own insertion listener first, so it renders before this runs.
  const unsubscribe = callout.onNodeInserted(() => syncIcon(callout));
  const cancel = () => {
    unsubscribe();
    stopWaiting.delete(callout);
    pending.delete(ref);
  };
  const ref = new WeakRef(cancel);
  stopWaiting.set(callout, cancel);
  pending.add(ref);
}

/**
 * Give an enhanced callout the calendar icon and take it away again.
 *
 * Obsidian's icon stays untouched next to ours, because a theme may have drawn it from inline SVG
 * that cannot be restored from the CSS value. Obsidian reads `--callout-icon` once: while
 * rendering, or on insertion for detached DOM. So ask for the calendar only after that.
 *
 * The calendar's name comes from the plugin's stylesheet, which Obsidian loads after `onload`. Until
 * it applies, the theme's icon stays. `syncIcons` covers callouts on the page when the stylesheet
 * arrives, and `syncOnInsertion` those that Reading view took off the page before.
 */
function syncIcon(callout: HTMLElement): void {
  const own = callout.querySelector<HTMLElement>(`:scope > .callout-title > .${ICON_CLASS}`);
  if (!callout.hasClass(ENHANCED_CLASS)) {
    stopWaiting.get(callout)?.();
    own?.remove();
    if (callout.hasClass(CALENDAR_CLASS)) callout.removeClass(CALENDAR_CLASS);
    return;
  }
  const original = callout.querySelector<HTMLElement>(`:scope > .callout-title > .callout-icon:not(.${ICON_CLASS})`);
  if (own || !original || callout.hasAttribute('data-callout-icon')) return stopWaiting.get(callout)?.();
  if (!callout.isConnected) return syncOnInsertion(callout);
  if (!original.firstChild) return;
  const cssValue = (property: string): string =>
    callout.ownerDocument.defaultView?.getComputedStyle(callout).getPropertyValue(property).trim() ?? '';
  if (!cssValue('--phc-stylesheet')) return syncOnInsertion(callout);
  stopWaiting.get(callout)?.();
  if (!callout.hasClass(CALENDAR_CLASS)) callout.addClass(CALENDAR_CLASS);
  const name = cssValue('--callout-icon').replace(/^(['"])(.*)\1$/, '$2');
  // Inline SVG from a snippet: Obsidian's icon already shows it, and it is not ours to parse.
  if (!name || name.startsWith('<')) return;
  const copy = callout.createDiv({ cls: ['callout-icon', ICON_CLASS] });
  original.before(copy);
  setIcon(copy, name);
}

/** Ties the enhancement of one callout to the lifetime of its rendered section. */
export class PeriodicNavChild extends MarkdownRenderChild {
  // Fires on DOM detachment (note close / re-render) only, not on plugin disable — see cleanupAll.
  onunload(): void {
    unenhance(this.containerEl);
  }
}

/** Remove everything the enhancer added to one callout. */
export function unenhance(callout: HTMLElement): void {
  for (const cls of [NAV_CLASS, WARNING_CLASS]) ownNodes(callout, cls).forEach((el) => el.remove());
  setAttributes(callout, { [SOURCE_ATTR]: null, [SOURCE_ID_ATTR]: null, 'data-phc-kind': null });
  mark(callout, false, false);
}

/** Plugin-unload sweep over every periodic callout the plugin has seen in a document. */
export function cleanupAll(doc: Document): void {
  for (const ref of pendingIcons.get(doc) ?? []) ref.deref()?.();
  pendingIcons.delete(doc);
  for (const callout of Array.from(doc.querySelectorAll<HTMLElement>(TRACKED_SELECTOR))) unenhance(callout);
}
