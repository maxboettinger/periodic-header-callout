// @vitest-environment jsdom
import { moment, type App, type MarkdownPostProcessorContext } from 'obsidian';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import PeriodicHeaderCalloutPlugin from '../src/main';
import { findNavButton, handleNavClick, type NavTarget } from '../src/render/click';
import { periodicPostProcessor, type NavDeps } from '../src/render/enhance';
import { normalizeSettings } from '../src/settings/model';
import { ALL_KINDS } from './fixtures';
import { fakeApp } from './helpers/fakeApp';
import { Notice } from './mocks/obsidian';

beforeAll(() => { moment.locale('en'); });
beforeEach(() => { document.body.replaceChildren(); Notice.last = null; });

const SOURCE = 'P/Daily/2026-09-07.md';
const deps: NavDeps = {
  kinds: () => ALL_KINDS, sourceId: () => 'original', exists: () => false, defaultBase: () => '', createMissing: () => true,
};

/** The arrows of a Live Preview style copy, each with an icon to click on. */
function clonedArrows(metadata?: string) {
  const root = createRoot(metadata);
  const clone = root.firstElementChild!.cloneNode(true) as HTMLElement;
  document.body.replaceChildren(clone);
  return Array.from(clone.querySelectorAll<HTMLElement>('.phc-nav')).map((btn) => {
    const svg = btn.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    return { wrap: clone, btn, svg };
  });
}

function createRoot(metadata?: string): HTMLElement {
  const root = document.body.createDiv();
  const callout = root.createDiv({ cls: 'callout', attr: { 'data-callout': 'periodic' } });
  if (metadata) callout.setAttribute('data-callout-metadata', metadata);
  periodicPostProcessor(root, { sourcePath: SOURCE, addChild: () => {} } as unknown as MarkdownPostProcessorContext, deps);
  return root;
}

/** Click `el` with the capture-phase handler the plugin puts on the document. */
function click(el: Element, init: MouseEventInit = {}) {
  const seen: NavTarget[] = [];
  let handled = false;
  const evt = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
  const listener = (e: MouseEvent): void => { handled = handleNavClick(e, (t) => seen.push(t)); };
  document.addEventListener('click', listener, { capture: true });
  el.dispatchEvent(evt);
  document.removeEventListener('click', listener, { capture: true });
  return { seen, handled, evt };
}

describe('handleNavClick', () => {
  it('reads every fact from a cloned arrow and stops propagation', () => {
    const [prev, next] = clonedArrows();
    let bubbled = false;
    next!.wrap.addEventListener('click', () => { bubbled = true; });
    const { seen, handled, evt } = click(next!.svg, { metaKey: true });
    expect(handled).toBe(true);
    expect(findNavButton(evt)).toBe(next!.btn);
    expect(seen).toEqual([{
      sourcePath: SOURCE, pin: undefined, direction: 1, kindId: 'daily', start: '2026-09-08', path: 'P/Daily/2026-09-08.md', newLeaf: 'tab',
    }]);
    expect(evt.defaultPrevented).toBe(true);
    expect(bubbled).toBe(false);
    expect(click(prev!.btn).seen).toMatchObject([{ direction: -1, start: '2026-09-06', newLeaf: false }]);
  });

  it('carries the pin of the callout', () => {
    const [, next] = clonedArrows('weekly');
    expect(click(next!.btn).seen).toMatchObject([{ pin: 'weekly', kindId: 'weekly', path: 'P/Weekly/2026-W38.md' }]);
  });

  it('ignores clicks elsewhere and arrows with missing or malformed data', () => {
    expect(click(document.body.createDiv())).toMatchObject({ seen: [], handled: false });
    for (const name of ['data-phc-kind', 'data-phc-start', 'data-phc-target', 'data-phc-source', 'data-phc-dir']) {
      const [, next] = clonedArrows();
      next!.btn.removeAttribute(name);
      expect(click(next!.btn)).toMatchObject({ seen: [], handled: false });
    }
    const [, missing] = clonedArrows();
    missing!.wrap.removeAttribute('data-phc-source-id');
    expect(click(missing!.btn)).toMatchObject({ seen: [], handled: false });
    const [, next] = clonedArrows();
    next!.btn.setAttribute('data-phc-dir', 'sideways');
    expect(click(next!.btn).handled).toBe(false);
  });
});

describe('navigate', () => {
  const arrow: NavTarget = {
    sourcePath: SOURCE, pin: 'weekly', direction: 1, kindId: 'weekly', start: '2026-09-13', path: 'P/Weekly/2026-W38.md', newLeaf: false,
  };
  function journal(files: Record<string, string>) {
    const vault = fakeApp(files);
    vault.app.workspace.getActiveFile = () => vault.app.vault.getFileByPath('Notes/Other.md');
    const plugin = new PeriodicHeaderCalloutPlugin(vault.app as unknown as App, {} as never);
    plugin.settings = normalizeSettings({ builtin: { weekly: { folder: 'P/Weekly' } } });
    return { ...vault, plugin };
  }

  it('follows the note the arrow was rendered in, not the active one', async () => {
    const { plugin, opened } = journal({ [SOURCE]: '', 'Notes/Other.md': '' });
    await plugin['navigate'](arrow);
    expect(opened).toEqual([{ path: arrow.path, newLeaf: false }]);
  });

  it('writes nothing when that note is gone', async () => {
    const { plugin, opened, createdPaths } = journal({ 'Notes/Other.md': '' });
    await plugin['navigate'](arrow);
    expect(opened).toEqual([]);
    expect(createdPaths).toEqual([]);
    expect(Notice.last).toBeTruthy();
  });
});
