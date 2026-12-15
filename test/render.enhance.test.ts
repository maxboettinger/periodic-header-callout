// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { moment, setIcon, type MarkdownPostProcessorContext } from 'obsidian';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PeriodKind } from '../src/period/types';
import { cleanupAll, periodicPostProcessor, refreshCallouts, syncIcons, unenhance, type NavDeps } from '../src/render/enhance';
import { ALL_KINDS, builtin } from './fixtures';

// Obsidian's setIcon replaces what the element showed. The shared mock only records the name.
vi.mock('obsidian', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  setIcon: (el: HTMLElement, icon: string) => {
    const svg = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', icon);
    el.replaceChildren(svg);
    el.setAttribute('data-icon', icon);
  },
}));

beforeAll(() => { moment.locale('en'); });
beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { document.head.replaceChildren(); });

interface Options {
  metadata?: string;
  existing?: string[];
  kinds?: PeriodKind[];
  base?: string;
  create?: boolean;
}

const DAILY = 'P/Daily/2026-09-07.md';
const fortnight = builtin('weekly', { id: 'fortnight', name: 'Fortnight', step: 2 });
const disabledWeekly = ALL_KINDS.map((k) => (k.id === 'weekly' ? { ...k, enabled: false } : k));

function makeCallout(parent: HTMLElement, metadata?: string): HTMLElement {
  const callout = parent.createDiv({ cls: 'callout', attr: { 'data-callout': 'periodic' } });
  if (metadata !== undefined) callout.setAttribute('data-callout-metadata', metadata);
  callout.createDiv({ cls: 'callout-title' }).createDiv({ cls: 'callout-title-inner', text: 'breadcrumb' });
  return callout;
}

/** Dependencies a test can change afterwards, the way settings and the vault change in the app. */
function makeDeps({ existing = [], kinds = ALL_KINDS, base = '', create = true }: Options = {}) {
  const state = { existing, kinds, base, create };
  const deps: NavDeps = {
    kinds: () => state.kinds,
    sourceId: () => 'original',
    exists: (p) => state.existing.includes(p),
    defaultBase: () => state.base,
    createMissing: () => state.create,
  };
  return { state, deps };
}

function process(root: HTMLElement, sourcePath: string, deps: NavDeps) {
  const children: { containerEl: HTMLElement; load(): void; unload(): void }[] = [];
  const addChild = (c: (typeof children)[number]) => { children.push(c); c.load(); };
  periodicPostProcessor(root, { sourcePath, addChild } as unknown as MarkdownPostProcessorContext, deps);
  return children;
}

function render(sourcePath: string, options: Options = {}) {
  const root = document.body.createDiv();
  const callout = makeCallout(root, options.metadata);
  const { state, deps } = makeDeps(options);
  return { root, callout, state, deps, children: process(root, sourcePath, deps) };
}

/** Live Preview shows a copy of the rendered callout: attributes survive, references do not. */
function cloneOf(callout: HTMLElement): HTMLElement {
  const clone = callout.cloneNode(true) as HTMLElement;
  document.body.appendChild(clone);
  return clone;
}

const buttons = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('.phc-nav'));
const targets = (el: HTMLElement) => buttons(el).map((b) => b.dataset.phcTarget);
const labels = (el: HTMLElement) => buttons(el).map((b) => b.getAttribute('aria-label'));
const warnings = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('.phc-warning'));
const warning = (el: HTMLElement) => warnings(el)[0]?.textContent ?? '';

describe('arrows', () => {
  it('adds prev/next buttons with navigation data', () => {
    const { callout } = render(DAILY, { existing: ['P/Daily/2026-09-06.md'] });
    expect(callout.classList.contains('phc-enhanced')).toBe(true);
    expect(callout.dataset.phcKind).toBe('daily');
    const [prev, next] = buttons(callout);
    expect(callout.firstElementChild).toBe(prev);
    expect(callout.lastElementChild).toBe(next);
    expect(prev?.classList.contains('phc-prev')).toBe(true);
    expect(prev?.getAttribute('data-icon')).toBe('chevron-left');
    expect(prev?.getAttribute('type')).toBe('button');
    expect({ ...prev!.dataset }).toEqual({
      icon: 'chevron-left', phcDir: 'prev', phcKind: 'daily', phcSource: DAILY, phcStart: '2026-09-06',
      phcTarget: 'P/Daily/2026-09-06.md', phcTitle: '2026-09-06', phcExists: '1',
    });
    expect(next!.dataset).toMatchObject({ phcDir: 'next', phcStart: '2026-09-08', phcTarget: 'P/Daily/2026-09-08.md', phcExists: '0' });
    expect(labels(callout)).toEqual(['Previous: 2026-09-06', 'Create next: 2026-09-08']);
  });

  it('crosses year boundaries and honours pinned kinds', () => {
    expect(targets(render('P/Monthly/2026-01.md').callout)).toEqual(['P/Monthly/2025-12.md', 'P/Monthly/2026-02.md']);
    const pinned = render('P/Daily/2026-09-08.md', { metadata: 'weekly' }).callout;
    expect(targets(pinned)).toEqual(['P/Weekly/2026-W36.md', 'P/Weekly/2026-W38.md']);
    expect(buttons(pinned).map((b) => b.dataset.phcPin)).toEqual(['weekly', 'weekly']);
    const season = render('P/Seasons/25-Winter Season.md').callout;
    expect(buttons(season).map((b) => b.dataset.phcTitle)).toEqual(['25-Fall Season', '26-Spring Season']);
  });

  it('stays in the journal of the note and puts an unset weekly kind in the default folder', () => {
    expect(targets(render('P/Work/2026-09-07.md').callout)).toEqual(['P/Work/2026-09-06.md', 'P/Work/2026-09-08.md']);
    const kinds = [builtin('daily'), builtin('weekly', { folder: '', folderSource: 'unset' })];
    const weekly = render('P/Work/2026-09-08.md', { metadata: 'weekly', kinds, base: 'P/Work' }).callout;
    expect(targets(weekly)).toEqual(['P/Work/2026-W36.md', 'P/Work/2026-W38.md']);
  });

  it('explains an inactive arrow when creating missing notes is off', () => {
    const { callout } = render(DAILY, { existing: ['P/Daily/2026-09-06.md'], create: false });
    expect(labels(callout)).toEqual(['Previous: 2026-09-06', 'Next: 2026-09-08 does not exist. Creating missing notes is off.']);
    expect(buttons(callout).map((b) => b.getAttribute('aria-disabled'))).toEqual([null, 'true']);
  });

  it('leaves unmatched notes alone and never mounts twice', () => {
    for (const metadata of [undefined, 'weekly']) {
      const { callout, children } = render('Notes/Meeting.md', { metadata });
      expect(callout.className).toBe('callout');
      expect(callout.children).toHaveLength(1);
      expect(children).toHaveLength(1);
    }
    const again = render(DAILY);
    expect(process(again.root, DAILY, again.deps)).toHaveLength(0);
    expect(buttons(again.callout)).toHaveLength(2);
  });

  it('cleans up an initially unmatched callout after a settings refresh', () => {
    const { callout, root, children, state, deps } = render(DAILY, { kinds: [] });
    expect(process(root, DAILY, deps)).toHaveLength(0);
    state.kinds = ALL_KINDS;
    refreshCallouts(document, deps);
    expect(buttons(callout)).toHaveLength(2);
    children[0]!.unload();
    expect(buttons(callout)).toHaveLength(0);
    expect(callout.hasAttribute('data-phc-source')).toBe(false);
  });

  it('labels both destinations when the entire date is in a folder', () => {
    const kinds = [builtin('daily', { format: 'YYYY-MM-DD/[Journal]' })];
    const { callout } = render('Work/2026-03-02/Journal.md', { kinds });
    expect(labels(callout)).toEqual(['Create previous: 2026-03-01/Journal', 'Create next: 2026-03-03/Journal']);
  });

  it('ignores callouts of other types', () => {
    const root = document.body.createDiv();
    root.createDiv({ cls: 'callout', attr: { 'data-callout': 'note' } });
    process(root, DAILY, makeDeps().deps);
    expect(root.querySelectorAll('.phc-nav')).toHaveLength(0);
  });
});

describe('periodic title wrapping', () => {
  it.each(['em', 'strong'] as const)('groups plain and %s dates without separators across refresh and cleanup', (tag) => {
    const callout = makeCallout(document.body);
    const title = callout.querySelector<HTMLElement>('.callout-title-inner')!;
    title.replaceChildren('❄️ ');
    const season = title.createEl('a', { cls: 'internal-link', text: '26-Winter Season' });
    title.append(' / 🗓️ ', ' ');
    const month = title.createEl('a', { cls: 'internal-link', attr: { 'data-href': '2026-12' } });
    month.createEl('em', { text: 'December' });
    title.append(' / ');
    const week = title.createEl(tag);
    week.append('📅', '\u00a0');
    week.createEl('a', { cls: 'internal-link', text: '2026-W51' });
    const original = title.innerHTML;
    const { deps } = makeDeps();
    const [child] = process(callout, DAILY, deps);
    const clone = cloneOf(callout);
    const observer = new MutationObserver(() => {});
    observer.observe(document.body, { childList: true, subtree: true });
    refreshCallouts(document, deps);
    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();

    for (const el of [callout, clone]) {
      expect(Array.from(el.querySelectorAll('.phc-label'), (item) => item.textContent))
        .toEqual(['❄️ 26-Winter Season', '🗓️  December', '📅\u00a02026-W51']);
      expect(el.querySelector(`${tag} > .phc-label > a`)?.textContent).toBe('2026-W51');
    }
    expect(title.querySelectorAll('a')[1]).toBe(month);
    expect(month.dataset.href).toBe('2026-12');
    child!.unload();
    expect(title.innerHTML).toBe(original);
    expect(title.querySelector('a')).toBe(season);
    cleanupAll(document);
    expect(clone.querySelector('.callout-title-inner')!.innerHTML).toBe(original);
  });

  it('leaves prose, ordinary links and callout content alone when arrows come and go', () => {
    const callout = makeCallout(document.body);
    const title = callout.querySelector<HTMLElement>('.callout-title-inner')!;
    title.replaceChildren('See ');
    title.createEl('a', { cls: 'internal-link', text: 'Notes' });
    title.append(' for 📅 ');
    title.createEl('a', { cls: 'internal-link', text: '2026-W51' });
    const embed = title.createSpan({ cls: 'internal-embed' });
    const inside = embed.createEl('em', { text: '📆 ' });
    inside.createEl('a', { cls: 'internal-link', text: 'Embedded' });
    const content = callout.createDiv({ cls: 'callout-content' });
    content.append(title.cloneNode(true));
    const original = title.innerHTML;
    const { state, deps } = makeDeps({ kinds: [] });
    process(callout, DAILY, deps);
    expect(title.innerHTML).toBe(original);
    state.kinds = ALL_KINDS;
    refreshCallouts(document, deps);
    expect(title.querySelector('.phc-label')?.textContent).toBe('📅 2026-W51');
    expect(embed.querySelector('.phc-label')).toBeNull();
    expect(content.firstElementChild!.innerHTML).toBe(original);
    state.kinds = [];
    refreshCallouts(document, deps);
    expect(title.innerHTML).toBe(original);
  });
});

describe('warnings', () => {
  it('disabled weekly pin shows a warning, no arrows and keeps the breadcrumb after unload', () => {
    const { callout, children } = render(DAILY, { metadata: 'weekly', kinds: disabledWeekly });
    expect(buttons(callout)).toHaveLength(0);
    expect(callout.querySelectorAll('.phc-warning')).toHaveLength(1);
    expect(warning(callout)).toMatch(/"weekly" is disabled/);
    expect(warnings(callout)[0]?.getAttribute('role')).toBe('note');
    children[0]!.unload();
    expect(callout.outerHTML).toBe(
      '<div class="callout" data-callout="periodic" data-callout-metadata="weekly"><div class="callout-title"><div class="callout-title-inner">breadcrumb</div></div></div>',
    );
  });

  it('names an unknown pin as plain text, also in an undated note', () => {
    expect(warning(render(DAILY, { metadata: 'wekly' }).callout)).toMatch(/unknown.*"wekly"/i);
    const { callout } = render('Notes/Meeting.md', { metadata: '<img/src=x>' });
    expect(warning(callout)).toContain('"<img/src=x>"');
    expect(callout.querySelector('img')).toBeNull();
  });

  it('shows why a format blocks navigation', () => {
    const kinds = [builtin('daily'), builtin('weekly', { format: 'YYYY-[W]WW' })];
    const { callout } = render(DAILY, { metadata: 'weekly', kinds });
    expect(buttons(callout)).toHaveLength(0);
    expect(warning(callout)).toContain('Week numbers need their own week-year');
  });

  it('explains how to pin an ambiguous note and what to change when a pin cannot help', () => {
    const kinds = [builtin('weekly'), fortnight, builtin('monthly')];
    const { callout } = render('P/Weekly/2026-W37.md', { kinds });
    expect(buttons(callout)).toHaveLength(0);
    expect(warning(callout)).toMatch(/more than one period.*\[!periodic\|weekly\]/);
    expect(targets(render('P/Weekly/2026-W37.md', { kinds, metadata: 'fortnight' }).callout))
      .toEqual(['P/Weekly/2026-W35.md', 'P/Weekly/2026-W39.md']);
    const projected = warning(render('P/Weekly/2026-W37.md', { kinds, metadata: 'monthly' }).callout);
    expect(projected).toMatch(/more than one period.*"monthly"/);
    expect(projected).not.toContain('[!periodic');
  });

  it('does not repeat on a second pass', () => {
    const { root, callout, deps } = render(DAILY, { metadata: 'wekly' });
    expect(process(root, DAILY, deps)).toHaveLength(0);
    refreshCallouts(document, deps);
    expect(warnings(callout)).toHaveLength(1);
  });
});

describe('cleanup', () => {
  it('unloading a callout restores it', () => {
    const { callout, children } = render(DAILY);
    const before = makeCallout(document.body).outerHTML;
    children[0]!.unload();
    expect(callout.outerHTML).toBe(before);
  });

  it('keeps nested callouts intact when the outer one unloads, and the other way round', () => {
    for (const unloaded of [0, 1]) {
      const root = document.body.createDiv();
      const outer = makeCallout(root);
      const inner = makeCallout(outer.createDiv({ cls: 'callout-content' }), 'wekly');
      const children = process(root, DAILY, makeDeps().deps);
      expect(children.map((c) => c.containerEl)).toEqual([outer, inner]);
      children[unloaded]!.unload();
      expect(buttons(outer)).toHaveLength(unloaded === 0 ? 0 : 2);
      expect(warnings(inner)).toHaveLength(unloaded === 0 ? 1 : 0);
    }
  });

  it('finds a nested callout when the rendered element is itself a callout', () => {
    const outer = makeCallout(document.body);
    const inner = makeCallout(outer.createDiv({ cls: 'callout-content' }));
    process(outer, DAILY, makeDeps().deps);
    expect(outer.querySelectorAll(':scope > .phc-nav')).toHaveLength(2);
    expect(buttons(inner)).toHaveLength(2);
  });

  it('cleanupAll sweeps arrows, warnings, clones and marks', () => {
    for (const el of [render(DAILY), render(DAILY, { metadata: 'wekly' }), render('Notes/Meeting.md')]) cloneOf(el.callout);
    cleanupAll(document);
    expect(document.querySelectorAll('.phc-nav, .phc-warning, .phc-enhanced, .phc-warned, [data-phc-source], [data-phc-kind]')).toHaveLength(0);
    expect(document.querySelectorAll('.callout-title-inner')).toHaveLength(6);
  });

  it('unenhance is a no-op on untouched callouts', () => {
    const el = document.body.createDiv({ cls: 'callout' });
    unenhance(el);
    expect(el.className).toBe('callout');
  });
});

describe('refreshCallouts', () => {
  it('clears a stale clone instead of binding it to a replacement at the same path', () => {
    const { callout, deps } = render(DAILY);
    const copy = cloneOf(callout);
    refreshCallouts(document, { ...deps, sourceId: () => 'replacement' });
    expect(buttons(copy)).toHaveLength(0);
    expect(copy.hasAttribute('data-phc-source-id')).toBe(false);
  });

  it('updates state and label together on cloned DOM and keeps the focused button', () => {
    const { callout, state, deps } = render(DAILY);
    const clone = cloneOf(callout);
    const next = buttons(clone)[1]!;
    next.focus();
    state.existing = ['P/Daily/2026-09-08.md'];
    refreshCallouts(document, deps);
    for (const el of [callout, clone]) {
      expect(buttons(el).map((b) => b.dataset.phcExists)).toEqual(['0', '1']);
      expect(labels(el)).toEqual(['Create previous: 2026-09-06', 'Next: 2026-09-08']);
    }
    expect(buttons(clone)[1]).toBe(next);
    expect(document.activeElement).toBe(next);

    state.create = false;
    refreshCallouts(document, deps);
    expect(labels(clone)[0]).toMatch(/Creating missing notes is off/);
    expect(buttons(clone)[0]?.getAttribute('aria-disabled')).toBe('true');
    state.create = true;
    refreshCallouts(document, deps);
    expect(buttons(clone)[0]?.hasAttribute('aria-disabled')).toBe(false);
  });

  it('switches clones between arrows, a warning and nothing as settings change', () => {
    const { callout, state, deps } = render(DAILY, { metadata: 'weekly' });
    const clone = cloneOf(callout);
    state.kinds = disabledWeekly;
    refreshCallouts(document, deps);
    expect(buttons(clone)).toHaveLength(0);
    expect(warning(clone)).toContain('"weekly"');
    expect(clone.hasAttribute('data-phc-kind')).toBe(false);

    state.kinds = [builtin('daily'), builtin('weekly', { folder: 'Moved' })];
    refreshCallouts(document, deps);
    expect(warnings(clone)).toHaveLength(0);
    expect(clone.classList.contains('phc-warned')).toBe(false);
    expect(targets(clone)).toEqual(['Moved/2026-W36.md', 'Moved/2026-W38.md']);

    state.kinds = [builtin('weekly')];
    refreshCallouts(document, deps);
    expect(clone.className).toBe('callout');
    expect(clone.children).toHaveLength(1);
  });

  it('adds arrows to a visible callout that had no match before', () => {
    const { callout, state, deps } = render(DAILY, { kinds: [builtin('weekly')] });
    const clone = cloneOf(callout);
    state.kinds = ALL_KINDS;
    refreshCallouts(document, deps);
    expect(targets(clone)).toEqual(['P/Daily/2026-09-06.md', 'P/Daily/2026-09-08.md']);
  });

  it('writes nothing when nothing changed, and one broken callout does not stop the rest', async () => {
    const first = render('P/Daily/2026-01-05.md');
    const second = render(DAILY);
    const seen: MutationRecord[] = [];
    const observer = new MutationObserver((records) => { seen.push(...records); });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    refreshCallouts(document, second.deps);
    await Promise.resolve();
    expect(seen).toEqual([]);
    observer.disconnect();

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exists = (p: string): boolean => { if (p.includes('2026-01')) throw new Error('broken'); return true; };
    refreshCallouts(document, { ...second.deps, exists });
    expect(log).toHaveBeenCalledTimes(1);
    expect(labels(second.callout)).toEqual(['Previous: 2026-09-06', 'Next: 2026-09-08']);
    expect(buttons(first.callout)).toHaveLength(2);
    log.mockRestore();
  });
});

describe('callout icon', () => {
  const CALENDAR = 'lucide-calendar-days';
  const PENCIL = 'lucide-pencil';
  // A theme's inline SVG, on a selector weaker than the plugin's own icon rule.
  const SVG_THEME = `.callout { --callout-icon: <svg viewBox="0 0 8 8"><path d="M0 0h8v8"/></svg>; }`;
  const NAMED_THEME = `.callout { --callout-icon: ${PENCIL}; }`;
  const PLUGIN_CSS = readFileSync('styles.css', 'utf8');

  function addStyle(css: string): void {
    document.head.append(new DOMParser().parseFromString(`<style>${css}</style>`, 'text/html').querySelector('style')!);
  }

  /** What Obsidian does with the value of --callout-icon: an SVG is inserted, a name goes to setIcon. */
  function obsidianRender(callout: HTMLElement, icon: HTMLElement): void {
    const value = getComputedStyle(callout).getPropertyValue('--callout-icon').trim();
    if (!value.startsWith('<svg')) return setIcon(icon, value);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'theme-icon');
    icon.replaceChildren(svg);
  }

  /**
   * A callout the way Obsidian hands it to a post processor. Attached, the icon is already there.
   * Detached, it is a placeholder that Obsidian fills when `insert` puts the callout on screen.
   */
  function addIconCallout(parent: HTMLElement, attr: Record<string, string> = {}): HTMLElement {
    const callout = makeCallout(parent);
    for (const [name, value] of Object.entries(attr)) callout.setAttribute(name, value);
    const title = callout.querySelector<HTMLElement>('.callout-title')!;
    const icon = title.createDiv({ cls: 'callout-icon' });
    title.insertBefore(icon, title.firstChild);
    if (callout.isConnected) obsidianRender(callout, icon);
    else {
      icon.createSpan();
      callout.addEventListener('node-inserted', () => obsidianRender(callout, icon), { once: true });
    }
    return callout;
  }

  function insert(root: HTMLElement): void {
    document.body.appendChild(root);
    for (const el of Array.from(root.querySelectorAll('.callout'))) el.dispatchEvent(new Event('node-inserted'));
  }

  function renderIcon({ theme = SVG_THEME, snippet = '', detached = false, attr = {} }: { theme?: string; snippet?: string; detached?: boolean; attr?: Record<string, string> } = {}) {
    // The app loads the theme first and snippets last; jsdom cascades by source order alone.
    addStyle(theme);
    addStyle(PLUGIN_CSS);
    addStyle(snippet);
    const root = detached ? document.createElement('div') : document.body.createDiv();
    const callout = addIconCallout(root, attr);
    const { state, deps } = makeDeps();
    const children = process(root, DAILY, deps);
    if (detached) insert(root);
    return { root, callout, state, deps, children };
  }

  /** The icons of this callout that the stylesheet leaves on screen, and so in the accessibility tree. */
  function shownIcons(callout: HTMLElement): string[] {
    return Array.from(callout.querySelectorAll<HTMLElement>(':scope > .callout-title > .callout-icon'))
      .filter((icon) => getComputedStyle(icon).display !== 'none')
      .map((icon) => icon.firstElementChild?.getAttribute('class') ?? 'empty');
  }

  for (const detached of [false, true]) {
    const view = detached ? 'detached while rendering' : 'already on screen';

    it(`restores a theme SVG in Reading view, callout ${view}`, () => {
      const { callout, children } = renderIcon({ detached });
      expect(shownIcons(callout)).toEqual([CALENDAR]);
      children[0]!.unload();
      expect(shownIcons(callout)).toEqual(['theme-icon']);
      expect(callout.querySelectorAll('.callout-icon')).toHaveLength(1);
    });

    it(`restores a theme SVG in a Live Preview clone, callout ${view}`, () => {
      const { callout } = renderIcon({ detached });
      const clone = cloneOf(callout);
      expect(shownIcons(clone)).toEqual([CALENDAR]);
      cleanupAll(document);
      for (const el of [callout, clone]) {
        expect(shownIcons(el)).toEqual(['theme-icon']);
        expect(el.querySelectorAll('.callout-icon')).toHaveLength(1);
      }
    });

    it(`restores a named icon, callout ${view}`, () => {
      const { callout, children } = renderIcon({ theme: NAMED_THEME, detached });
      expect(shownIcons(callout)).toEqual([CALENDAR]);
      children[0]!.unload();
      expect(shownIcons(callout)).toEqual([PENCIL]);
    });
  }

  it('leaves a nested callout its icon when the outer one is cleaned up, and the other way round', () => {
    for (const unloaded of [0, 1]) {
      document.head.replaceChildren();
      addStyle(SVG_THEME);
      addStyle(PLUGIN_CSS);
      const root = document.body.createDiv();
      const outer = addIconCallout(root);
      const inner = addIconCallout(outer.createDiv({ cls: 'callout-content' }));
      const children = process(root, DAILY, makeDeps().deps);
      expect([shownIcons(outer), shownIcons(inner)]).toEqual([[CALENDAR], [CALENDAR]]);
      children[unloaded]!.unload();
      expect(shownIcons(outer)).toEqual([unloaded === 0 ? 'theme-icon' : CALENDAR]);
      expect(shownIcons(inner)).toEqual([unloaded === 1 ? 'theme-icon' : CALENDAR]);
    }
  });

  it('keeps one plugin icon after enhancing twice, and cleanup removes it', () => {
    const { root, callout, deps } = renderIcon();
    expect(process(root, DAILY, deps)).toHaveLength(0);
    refreshCallouts(document, deps);
    expect(callout.querySelectorAll('.callout-icon')).toHaveLength(2);
    expect(shownIcons(callout)).toEqual([CALENDAR]);
    cleanupAll(document);
    expect(shownIcons(callout)).toEqual(['theme-icon']);
    refreshCallouts(document, deps);
    process(root, DAILY, deps);
    expect(callout.querySelectorAll('.callout-icon')).toHaveLength(2);
    cleanupAll(document);
    expect(shownIcons(callout)).toEqual(['theme-icon']);
    expect(callout.querySelectorAll('.callout-icon')).toHaveLength(1);
  });

  it.each(['stylesheet', 'unenhance', 'unload', 'unload while detached'])(
    'removes the insertion listener immediately on %s', (end) => {
      addStyle(NAMED_THEME);
      const root = document.body.createDiv();
      const callout = addIconCallout(root);
      const listen = vi.spyOn(callout, 'onNodeInserted');
      const remove = vi.spyOn(callout, 'removeEventListener');
      const { deps } = makeDeps();
      process(root, DAILY, deps);
      refreshCallouts(document, deps);
      expect(listen).toHaveBeenCalledTimes(1);
      if (end === 'stylesheet') {
        addStyle(PLUGIN_CSS);
        syncIcons(document);
        expect(shownIcons(callout)).toEqual([CALENDAR]);
      } else if (end === 'unenhance') {
        unenhance(callout);
      } else {
        if (end === 'unload while detached') root.remove();
        cleanupAll(document);
      }
      expect(remove).toHaveBeenCalledWith('node-inserted', listen.mock.calls[0]![0]);
      cleanupAll(document);
      expect(remove).toHaveBeenCalledTimes(1);
    });

  it('adds no icon to a callout that is inserted after the plugin was cleaned up', () => {
    addStyle(SVG_THEME);
    const root = document.createElement('div');
    const callout = addIconCallout(root);
    process(root, DAILY, makeDeps().deps);
    cleanupAll(document);
    insert(root);
    expect(callout.querySelectorAll('.callout-icon')).toHaveLength(1);
  });

  // Obsidian inserts styles.css after onload, and can render open notes before that.
  it.each([['inline SVG', SVG_THEME, 'theme-icon'], ['a named icon', NAMED_THEME, PENCIL]])(
    'shows %s of the theme until the plugin stylesheet applies, then the calendar', (_name, theme, icon) => {
      addStyle(theme);
      addStyle('body { --phc-nav-size: 40px; }');
      const root = document.body.createDiv();
      const callout = addIconCallout(root);
      const { deps } = makeDeps();
      process(root, DAILY, deps);
      refreshCallouts(document, deps);
      const clone = cloneOf(callout);
      expect([shownIcons(callout), shownIcons(clone)]).toEqual([[icon], [icon]]);
      addStyle(PLUGIN_CSS);
      syncIcons(document);
      for (const el of [callout, clone]) {
        expect(shownIcons(el)).toEqual([CALENDAR]);
        expect(el.querySelectorAll('.callout-icon')).toHaveLength(2);
      }
      cleanupAll(document);
      expect([shownIcons(callout), shownIcons(clone)]).toEqual([[icon], [icon]]);
    });

  // Reading view of a long note takes sections off the page and puts them back on scroll.
  it.each([true, false])('gives a section the calendar that was off the page when the stylesheet arrived (plugin still on: %s)', (on) => {
    addStyle(NAMED_THEME);
    const root = document.body.createDiv();
    const callout = addIconCallout(root);
    const { deps } = makeDeps();
    process(root, DAILY, deps);
    refreshCallouts(document, deps);
    root.remove();
    insert(root);
    expect(shownIcons(callout)).toEqual([PENCIL]);
    root.remove();
    addStyle(PLUGIN_CSS);
    syncIcons(document);
    if (!on) cleanupAll(document);
    insert(root);
    expect(shownIcons(callout)).toEqual([on ? CALENDAR : PENCIL]);
    expect(callout.querySelectorAll('.callout-icon')).toHaveLength(on ? 2 : 1);
  });

  it('gives a clone without its plugin icon one on the next refresh', () => {
    addStyle(SVG_THEME);
    addStyle(PLUGIN_CSS);
    const root = document.createElement('div');
    const callout = addIconCallout(root);
    const { deps } = makeDeps();
    process(root, DAILY, deps);
    const clone = cloneOf(callout);
    refreshCallouts(document, deps);
    expect(clone.querySelectorAll('.phc-callout-icon')).toHaveLength(1);
  });

  it('follows the callout when it gains or loses its arrows', () => {
    const { callout, state, deps } = renderIcon();
    state.kinds = [builtin('weekly')];
    refreshCallouts(document, deps);
    expect(shownIcons(callout)).toEqual(['theme-icon']);
    state.kinds = ALL_KINDS;
    refreshCallouts(document, deps);
    expect(shownIcons(callout)).toEqual([CALENDAR]);
  });

  it('lets a snippet choose the icon', () => {
    const { callout } = renderIcon({ snippet: '.callout[data-callout="periodic"] { --callout-icon: lucide-star; }' });
    expect(shownIcons(callout)).toEqual(['lucide-star']);
  });

  it('leaves an icon set on the callout itself', () => {
    const { callout } = renderIcon({ theme: NAMED_THEME, attr: { 'data-callout-icon': 'star' } });
    expect(shownIcons(callout)).toEqual([PENCIL]);
    expect(callout.querySelectorAll('.callout-icon')).toHaveLength(1);
  });
});
