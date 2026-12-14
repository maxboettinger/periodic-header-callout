import { describe, expect, it } from 'vitest';
import { resolveStep, type StepResult, type StepTarget } from '../src/period/resolve';
import { DEFAULT_SETTINGS, effectiveKinds, normalizeSettings } from '../src/settings/model';
import { builtin } from './fixtures';

function target(result: StepResult): StepTarget {
  if (result.status !== 'target') throw new Error(`Expected target, got ${result.status}`);
  return result;
}

const daily = builtin('daily', { folder: 'Journal' });
const nested = { ...daily, format: 'YYYY/MM/YYYY-MM-DD' };
const weekly = builtin('weekly', { folder: 'Journal', format: 'GGGG-[W]WW' });
const fortnight = { ...weekly, id: 'fortnight', step: 2 };
const source = 'Journal/Work/2026-03-04.md';

describe('same journal', () => {
  it('Work journal crosses March', () => {
    const next = target(resolveStep('Journal/Work/2026/03/2026-03-31.md', undefined, 1, [nested], 'Inbox'));
    expect(next.path).toBe('Journal/Work/2026/04/2026-04-01.md');
  });

  it.each([
    ['Journal/Work/2026/04/2026-04-01.md', -1, 'Journal/Work/2026/03/2026-03-31.md'],
    ['Journal/Work/2026/12/2026-12-31.md', 1, 'Journal/Work/2027/01/2027-01-01.md'],
    ['Journal/Work/2027/01/2027-01-01.md', -1, 'Journal/Work/2026/12/2026-12-31.md'],
    ['2026/12/2026-12-31.md', 1, '2027/01/2027-01-01.md'],
  ] as const)('recomputes folders from %s', (path, direction, expected) => {
    expect(resolveStep(path, 'daily', direction, [nested], 'Inbox')).toMatchObject({ status: 'target', path: expected });
  });

  it('resolves the missing Sunday and only the Work copy of a duplicate', () => {
    const kinds = effectiveKinds(DEFAULT_SETTINGS, (id) => id === 'daily' ? { folder: 'Journal' } : {});
    const notes = new Map([
      ['Journal/Work/2026-02-27.md', 'Friday'],
      ['Journal/2026-03-05.md', 'Parent copy'],
    ]);
    const previous = target(resolveStep('Journal/Work/2026-03-02.md', undefined, -1, kinds, 'Inbox'));
    expect(previous.path).toBe('Journal/Work/2026-03-01.md');
    expect(notes.has(previous.path)).toBe(false);

    const next = target(resolveStep(source, undefined, 1, kinds, 'Inbox'));
    expect(next.path).toBe('Journal/Work/2026-03-05.md');
    expect(notes.has(next.path)).toBe(false);
    notes.set('Journal/Work/2026-03-05.md', 'Work copy');
    expect(notes.get(next.path)).toBe('Work copy');
  });

  it.each([
    ['Journal/Work/2026-W10.md', 1, weekly, 'Journal/Work/2026-W11.md'],
    ['2026-W10.md', 1, weekly, '2026-W11.md'],
  ] as const)('keeps weekly steps in the folder of %s', (path, direction, kind, expected) => {
    expect(resolveStep(path, undefined, direction, [kind], 'Inbox')).toMatchObject({ status: 'target', path: expected });
  });

  it.each([
    ['Journal/2026/03/2026-04-01.md', nested.format],
    ['Journal/2025/03/2026-03-01.md', nested.format],
    ['Journal/03/2026-03-01.md', nested.format],
    ['Journal/2026/03/2026-03-01.md', 'YYYY/M/YYYY-MM-DD'],
    ['Journal/2026/march/2026-03-01.md', 'YYYY/MMMM/YYYY-MM-DD'],
  ])('requires an exact suffix for %s with %s', (path, format) => {
    const kinds = [{ ...nested, format }, weekly];
    expect(resolveStep(path, undefined, 1, kinds, '')).toEqual({ status: 'unmatched' });
    expect(resolveStep(path, 'weekly', 1, kinds, '')).toEqual({ status: 'unmatched' });
  });
});

describe('pins', () => {
  it.each(['wekly', 'weekly'])('rejects unknown or disabled pin %s', (pin) => {
    const result = resolveStep(source, pin, 1, [daily, { ...weekly, enabled: false }], '');
    expect(result.status).toBe('invalid-pin');
  });

  it.each([
    ['unset', '', '/', '2026-W11.md'],
    ['unset', '', 'Journal/Work', 'Journal/Work/2026-W11.md'],
    ['unset', '', 'Inbox', 'Inbox/2026-W11.md'],
    ['explicit', '', 'Inbox', '2026-W11.md'],
    ['explicit', '/', 'Inbox', '2026-W11.md'],
    ['explicit', 'Weekly', 'Inbox', 'Weekly/2026-W11.md'],
    ['explicit', 'Weekly/', 'Inbox', 'Weekly/2026-W11.md'],
    ['explicit', '/Weekly', 'Inbox', 'Weekly/2026-W11.md'],
    ['detected', '/Weekly/', 'Inbox', 'Weekly/2026-W11.md'],
    ['detected', 'Detected', 'Inbox', 'Detected/2026-W11.md'],
  ] as const)('uses %s folder "%s" with default "%s"', (folderSource, folder, base, expected) => {
    const kind = { ...weekly, folderSource, folder };
    const result = resolveStep(source, 'weekly', 1, [daily, kind], base);
    expect(result).toMatchObject({ status: 'target', kind, path: expected });
    expect(kind.folder).toBe(folder);
    expect(target(result).start.format('YYYY-MM-DD')).toBe('2026-03-09');
  });

  it.each(['Inbox//Weeks', '/Inbox/../Weeks/', '//Weekly', 'Weekly//', '//'])('rejects unsafe weekly folder "%s"', (folder) => {
    const result = resolveStep(source, 'weekly', 1, [daily, { ...weekly, folder }], 'Inbox');
    expect(result.status).toBe('invalid-format');
  });

  it('uses the actual source date when the settings samples would reject a long step', () => {
    const longYears = builtin('yearly', { format: 'YY', step: 45 });
    expect(resolveStep('2015-03-04.md', 'yearly', 1, [daily, longYears], '')).toMatchObject({ path: 'P/Yearly/60.md' });
    expect(resolveStep(source, 'yearly', 1, [daily, longYears], '')).toMatchObject({ status: 'invalid-format' });
  });

  it('appends a nested weekly path once to the supplied base', () => {
    const kind = builtin('weekly', { folder: '', folderSource: 'unset', format: 'GGGG/GGGG-[W]WW' });
    expect(resolveStep(source, 'weekly', 1, [daily, kind], 'Inbox')).toMatchObject({ path: 'Inbox/2026/2026-W11.md' });
  });
});

describe('competing matches', () => {
  const week = 'Journal/Work/2026-W10.md';
  it('prefers the exact folder and then the deepest ancestor', () => {
    const parent = { ...fortnight, folder: 'Journal/Work' };
    for (const path of [week, 'Journal/Work/Team/2026-W10.md']) {
      expect(resolveStep(path, undefined, 1, [weekly, parent], '')).toMatchObject({ kind: parent });
    }
  });

  it('stops at conflicting periods even when a third pin would project both to the same month', () => {
    const kinds = [weekly, fortnight, builtin('monthly')];
    expect(resolveStep(week, undefined, 1, kinds, '')).toEqual({ status: 'ambiguous' });
    expect(resolveStep(week, 'monthly', 1, kinds, '')).toEqual({ status: 'ambiguous' });
    expect(resolveStep(week, 'fortnight', 1, kinds, '')).toMatchObject({ path: 'Journal/Work/2026-W12.md' });
  });

  it('stops at conflicting targets for the same interval', () => {
    const alternate = { ...daily, id: 'unpadded', format: 'YYYY-M-D' };
    expect(resolveStep(source, undefined, 1, [daily, alternate], '')).toEqual({ status: 'ambiguous' });
  });

  it('ranks an explicit root above an unset folder', () => {
    const unset = { ...weekly, folder: '', folderSource: 'unset' as const };
    const root = { ...fortnight, folder: '/' };
    expect(resolveStep('2026-W10.md', undefined, 1, [unset, root], '')).toMatchObject({ path: '2026-W12.md' });
  });

  it('compares adjacent dates when units describe the same interval', () => {
    const quarter = builtin('quarterly', { format: 'YYYY-[Q]Q' });
    const grid = { ...quarter, id: 'grid', unit: 'month' as const, step: 3, anchorMonth: 1 };
    expect(resolveStep('2026-Q2.md', undefined, 1, [quarter, grid], '')).toMatchObject({
      kind: quarter, path: '2026-Q3.md',
    });
  });

  it('keeps settings order for equivalent candidates', () => {
    const other = { ...daily, id: 'other' };
    expect(resolveStep(source, undefined, 1, [other, daily], '')).toMatchObject({ kind: other });
  });

  it('carries all equally ranked kinds when their templates differ', () => {
    const first = { ...daily, template: 'Templates/Daily' };
    const second = { ...daily, id: 'alternate', template: 'Templates/Alternate.md' };
    const third = { ...daily, id: 'third', template: 'Templates/Daily.md' };
    const lower = { ...daily, id: 'root', folder: '/', template: 'Templates/Root' };
    expect(resolveStep(source, undefined, -1, [first, second, third, lower], '')).toMatchObject({
      kind: first, path: 'Journal/Work/2026-03-03.md', templateConflict: [first, second, third],
    });
    expect(target(resolveStep(source, 'alternate', 1, [first, second], '')).templateConflict).toBeUndefined();
    expect(target(resolveStep(source, 'weekly', 1, [first, second, weekly], '')).templateConflict).toBeUndefined();
  });

  it('compares the effective template after detection and user overrides', () => {
    const detect = (id: string) => id === 'daily' ? { template: 'Templates/Daily.md' } : {};
    const custom = [{ name: 'Alternate', folder: 'Journal', unit: 'day', format: 'YYYY-MM-DD', template: 'Templates/Daily' }];
    const resolve = (useDetectedTemplates: boolean, template = '') => {
      const settings = normalizeSettings({ builtin: { daily: { folder: 'Journal', template } }, custom, useDetectedTemplates });
      return target(resolveStep(source, undefined, 1, effectiveKinds(settings, detect), ''));
    };
    expect(resolve(true).templateConflict).toBeUndefined();
    expect(resolve(false).templateConflict?.map(({ id }) => id)).toEqual(['daily', 'alternate']);
    expect(resolve(true, 'Templates/Override').templateConflict?.map(({ id }) => id)).toEqual(['daily', 'alternate']);
  });
});

describe('invalid formats', () => {
  it('blocks a projected target that names the source on a case-insensitive disk', () => {
    const swapped = { ...daily, format: 'YYYY-DD-MM' };
    const alternate = { ...daily, id: 'alternate', format: '[Work]/YYYY-MM-DD', step: 30 };
    // April 3 minus 30 days lands on March 4 in the same folder.
    const result = resolveStep('Journal/work/2026-03-04.md', 'alternate', -1, [swapped, alternate], '');
    expect(result.status).toBe('invalid-format');
  });

  it('rejects a malformed default folder before normalization can hide the empty segment', () => {
    const unset = builtin('weekly', { folderSource: 'unset', folder: '' });
    expect(resolveStep(source, 'weekly', 1, [daily, unset], 'Inbox//Weeks')).toMatchObject({ status: 'invalid-format' });
  });

  it.each([
    [source, undefined, [{ ...daily, step: 0 }]],
    [source, 'weekly', [daily, { ...weekly, format: 'YYYY-[W]WW' }]],
    [source, 'weekly', [daily, { ...weekly, folder: '../Outside' }]],
    [source, 'weekly', [{ ...daily, step: 0 }, weekly]],
    ['Journal/2026-03.md', undefined, [builtin('monthly', { step: 5 })]],
  ] as const)('explains why %s cannot navigate with pin %s', (path, pin, kinds) => {
    const result = resolveStep(path, pin, 1, [...kinds], '');
    expect(result.status).toBe('invalid-format');
    if (result.status === 'invalid-format') expect(result.reason).toMatch(/\S/);
    expect(result).not.toHaveProperty('path');
  });
});
