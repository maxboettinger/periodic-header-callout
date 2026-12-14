import { moment } from 'obsidian';
import { beforeAll, describe, expect, it } from 'vitest';
import { basename, candidateOrder, discoverPeriod, kindToken, parentFolder, titleFor } from '../src/period/discover';
import { ALL_KINDS, builtin, season } from './fixtures';

function matched(path: string, pin?: string, kinds = ALL_KINDS) {
  const result = discoverPeriod(path, pin, kinds, '');
  if (result.status !== 'matched') throw new Error(result.status);
  return result;
}
beforeAll(() => { moment.locale('en'); });

describe('path helpers', () => {
  it('extracts basenames and parents', () => {
    expect(basename('P/Daily/2026-09-07.md')).toBe('2026-09-07');
    expect(basename('2026.md')).toBe('2026');
    expect(parentFolder('P/Daily/2026-09-07.md')).toBe('P/Daily');
    expect(parentFolder('2026.md')).toBe('');
  });
  it('reads the first metadata token', () => {
    expect(kindToken('daily')).toBe('daily');
    expect(kindToken('  Weekly extra ')).toBe('weekly');
    expect(kindToken('')).toBeUndefined();
    expect(kindToken(undefined)).toBeUndefined();
  });
  it('matches the trailing segments of a nested format', () => {
    const k = builtin('daily', { format: 'YYYY/MM/YYYY-MM-DD' });
    expect(titleFor('P/Daily/2026/09/2026-09-07.md', k)).toBe('2026/09/2026-09-07');
    expect(titleFor('P/Daily/Work/2026/09/2026-09-07.md', k)).toBe('2026/09/2026-09-07');
    expect(titleFor('Elsewhere/2026-09-07.md', k)).toBe('2026-09-07');
  });
});

describe('candidateOrder', () => {
  it('ranks own folder, then deepest ancestor, then the rest', () => {
    const root = builtin('yearly', { folder: '' });
    const p = builtin('monthly', { folder: 'P' });
    const daily = builtin('daily', { folder: 'P/Daily' });
    const weekly = builtin('weekly', { folder: 'P/Weekly' });
    expect(candidateOrder('P/Daily/x.md', [root, weekly, p, daily]).map((k) => k.id)).toEqual(['daily', 'monthly', 'yearly', 'weekly']);
  });
  it('drops disabled kinds', () => {
    expect(candidateOrder('P/Daily/x.md', [builtin('daily', { enabled: false })])).toEqual([]);
  });
});

describe('discoverPeriod', () => {
  it.each([
    ['P/Daily/2026-09-07.md', undefined, 'daily', '2026-09-07'],
    ['P/Weekly/2026.md', undefined, 'yearly', '2026-01-01'],
    ['P/Seasons/26-Fall Season.md', undefined, 'season', '2026-09-01'],
    ['Inbox/2026-W37.md', undefined, 'weekly', '2026-09-06'],
    ['P/Daily/2026-09-08.md', 'weekly', 'weekly', '2026-09-06'],
    ['P/Daily/2026-02-14.md', 'season', 'season', '2025-12-01'],
    ['Anywhere/2026-09.md', 'monthly', 'monthly', '2026-09-01'],
  ] as const)('resolves %s with pin %s to %s', (path, pin, kind, start) => {
    const result = matched(path, pin);
    expect(result.kind.id).toBe(kind);
    expect(result.start.format('YYYY-MM-DD')).toBe(start);
  });
  it('rejects unknown and disabled pins', () => {
    const path = 'P/Daily/2026-09-07.md';
    expect(discoverPeriod(path, 'bogus', ALL_KINDS, '').status).toBe('invalid-pin');
    const kinds = ALL_KINDS.map((k) => (k.id === 'weekly' ? { ...k, enabled: false } : k));
    expect(discoverPeriod(path, 'weekly', kinds, '').status).toBe('invalid-pin');
  });
  it('keeps the inferred base separate from the configured folder', () => {
    const daily = builtin('daily', { format: 'YYYY/MM/YYYY-MM-DD' });
    const result = matched('P/Daily/Work/2026/03/2026-03-31.md', undefined, [daily]);
    expect(result.start.format('YYYY-MM-DD')).toBe('2026-03-31');
    expect(result.base).toBe('P/Daily/Work');
    expect(result.kind.folder).toBe('P/Daily');
    expect(result.next.path).toBe('P/Daily/Work/2026/04/2026-04-01.md');
  });
  it('distinguishes ambiguous and invalid definitions', () => {
    const weekly = builtin('weekly');
    const fortnight = { ...weekly, id: 'fortnight', step: 2 };
    expect(discoverPeriod('2026-W37.md', undefined, [weekly, fortnight], '').status).toBe('ambiguous');
    expect(discoverPeriod('2026-W37.md', 'weekly', [{ ...weekly, step: 0 }], '').status).toBe('invalid-format');
  });
  it('reports an unmatched title with or without a pin', () => {
    expect(discoverPeriod('Notes/Meeting.md', undefined, ALL_KINDS, '').status).toBe('unmatched');
    expect(discoverPeriod('Notes/Meeting.md', 'daily', ALL_KINDS, '').status).toBe('unmatched');
    expect(discoverPeriod(season.folder + '/x.md', undefined, [], '').status).toBe('unmatched');
  });
});
