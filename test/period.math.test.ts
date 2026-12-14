import { moment } from 'obsidian';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { formatTitle, labelIndex, navigationProblem, parseTitle, pathProblem, shift, startOf, targetPath, validateKind } from '../src/period/math';
import type { PeriodKind } from '../src/period/types';
import { builtin, season } from './fixtures';

const daily = builtin('daily'), weekly = builtin('weekly'), monthly = builtin('monthly'), quarterly = builtin('quarterly'), yearly = builtin('yearly');
const day = (s: string) => moment(s, 'YYYY-MM-DD', true);
const iso = (m: moment.Moment | null) => m?.format('YYYY-MM-DD') ?? null;
const row = (kind: PeriodKind, title: string, start: string) => ({ id: kind.id, kind, title, start });
const shiftRow = (kind: PeriodKind, title: string, n: number, expected: string) => ({ id: kind.id, kind, title, n, expected });

const isoWeekly = builtin('weekly', { format: 'GGGG-[W]WW' });
const step = (kind: PeriodKind, title: string, n: number) => formatTitle(kind, shift(kind, parseTitle(title, kind)!, n));
const useLocale = (locale: string) => { expect(moment.locale(locale)).toBe(locale); };

beforeAll(() => { moment.locale('en'); });
afterEach(() => { moment.locale('en'); });

describe('parseTitle / formatTitle round trips', () => {
  it.each([
    row(daily, '2026-09-07', '2026-09-07'),
    row(weekly, '2026-W37', '2026-09-06'),
    row(monthly, '2026-09', '2026-09-01'),
    row(quarterly, '2026-Q3', '2026-07-01'),
    row(yearly, '2026', '2026-01-01'),
    row(season, '25-Winter Season', '2025-12-01'),
    row(season, '26-Fall Season', '2026-09-01'),
  ])('$id: $title starts $start', ({ kind, title, start }) => {
    const m = parseTitle(title, kind);
    expect(iso(m)).toBe(start);
    expect(formatTitle(kind, m!)).toBe(title);
  });

  it.each([
    row(weekly, '2026-W53', ''), row(daily, '2026-02-30', ''), row(quarterly, '2026-Q5', ''), row(yearly, '2026-09', ''), row(monthly, '2026', ''),
    row(season, '26-Autumn Season', ''), row(weekly, '2026-09-07', ''), row(daily, '2026-9-7', ''), row(season, '2026-09', ''),
  ])('rejects $id title $title', ({ kind, title }) => {
    expect(parseTitle(title, kind)).toBeNull();
  });

  it('prefers the longest matching label', () => {
    const k = { ...season, labels: ['Summer', 'Late Summer', 'Fall', 'Winter'], format: '{label} YYYY' };
    expect(iso(parseTitle('Late Summer 2026', k))).toBe('2026-03-01');
    expect(iso(parseTitle('Summer 2026', k))).toBe('2026-12-01');
  });
});

describe('parseTitle with repeated components', () => {
  const nested = builtin('daily', { format: 'YYYY/MM/YYYY-MM-DD' });
  const numberedSeason: PeriodKind = { ...season, format: 'YYYY/MM-{label}' };

  it.each([
    row(nested, '2026/03/2026-03-31', '2026-03-31'),
    row(builtin('daily', { format: 'gggg/[W]ww/YYYY-MM-DD' }), '2026/W01/2025-12-28', '2025-12-28'),
    row(builtin('weekly', { format: 'YYYY/gggg-[W]ww' }), '2025/2026-W01', '2025-12-28'),
    row(numberedSeason, '2025/12-Winter', '2025-12-01'),
  ])('accepts agreeing parts: $title', ({ kind, title, start }) => {
    const m = parseTitle(title, kind);
    expect(iso(m)).toBe(start);
    expect(formatTitle(kind, m!)).toBe(title);
  });

  it.each([
    row(nested, '2026/03/2026-04-01', ''),
    row(nested, '2025/03/2026-03-04', ''),
    row(builtin('daily', { format: 'gggg/[W]ww/YYYY-MM-DD' }), '2025/W52/2025-12-28', ''),
    row(builtin('weekly', { format: 'YYYY/gggg-[W]ww' }), '2024/2026-W01', ''),
    row(numberedSeason, '2025/11-Winter', ''),
  ])('rejects conflicting parts: $title', ({ kind, title }) => {
    expect(parseTitle(title, kind)).toBeNull();
  });

  it('still accepts other capitalization and zero padding', () => {
    expect(iso(parseTitle('march 2026', builtin('monthly', { format: 'MMMM YYYY' })))).toBe('2026-03-01');
    expect(iso(parseTitle('2026-03-04', builtin('daily', { format: 'YYYY-M-D' })))).toBe('2026-03-04');
  });
});

describe('labels', () => {
  it('Winter belongs to its start year', () => {
    expect(formatTitle(season, startOf(season, day('2026-02-14')))).toBe('25-Winter Season');
  });
  it('fills every label token', () => {
    const k = { ...season, format: 'YYYY/{label}/YY-{label}' };
    expect(formatTitle(k, day('2025-12-01'))).toBe('2025/Winter/25-Winter');
    expect(iso(parseTitle('2025/Winter/25-Winter', k))).toBe('2025-12-01');
  });
  it('keeps a bracketed label token as literal text', () => {
    const k = builtin('monthly', { format: 'YYYY-MM [{label}]' });
    expect(formatTitle(k, day('2026-09-01'))).toBe('2026-09 {label}');
    expect(iso(parseTitle('2026-09 {label}', k))).toBe('2026-09-01');
  });
});

describe('shift', () => {
  it.each([
    shiftRow(monthly, '2026-01', -1, '2025-12'),
    shiftRow(daily, '2026-01-01', -1, '2025-12-31'),
    shiftRow(daily, '2028-03-01', -1, '2028-02-29'),
    shiftRow(daily, '2027-02-28', 1, '2027-03-01'),
    shiftRow(weekly, '2026-W01', -1, '2025-W52'),
    shiftRow(weekly, '2026-W52', 1, '2027-W01'),
    shiftRow(quarterly, '2026-Q1', -1, '2025-Q4'),
    shiftRow(yearly, '2026', 1, '2027'),
    shiftRow(season, '25-Winter Season', -1, '25-Fall Season'),
    shiftRow(season, '25-Fall Season', 1, '25-Winter Season'),
    shiftRow(season, '26-Fall Season', 1, '26-Winter Season'),
    shiftRow(season, '26-Summer Season', 2, '26-Winter Season'),
    shiftRow(season, '26-Winter Season', 1, '27-Spring Season'),
  ])('$id: $title shifted $n → $expected', ({ kind, title, n, expected }) => {
    expect(formatTitle(kind, shift(kind, parseTitle(title, kind)!, n))).toBe(expected);
  });
});

describe('week boundaries', () => {
  it('ISO week 53 advances in English', () => {
    const nextTitle = step(isoWeekly, '2020-W53', 1);
    expect(nextTitle).toBe('2021-W01');
  });

  // 2025-12-28 is a Sunday: the first day of a week in en, the last one in de and ISO.
  it.each([
    { locale: 'en', kind: weekly, start: '2025-12-28', title: '2026-W01', prev: '2025-W52', next: '2026-W02' },
    { locale: 'de', kind: weekly, start: '2025-12-22', title: '2025-W52', prev: '2025-W51', next: '2026-W01' },
    { locale: 'en', kind: isoWeekly, start: '2025-12-22', title: '2025-W52', prev: '2025-W51', next: '2026-W01' },
    { locale: 'de', kind: isoWeekly, start: '2025-12-22', title: '2025-W52', prev: '2025-W51', next: '2026-W01' },
  ])('2025-12-28 in $locale with $kind.format is $title', ({ locale, kind, start, title, prev, next }) => {
    useLocale(locale);
    const m = startOf(kind, day('2025-12-28'));
    expect(iso(m)).toBe(start);
    expect(formatTitle(kind, m)).toBe(title);
    expect(step(kind, title, -1)).toBe(prev);
    expect(step(kind, title, 1)).toBe(next);
    expect(step(kind, prev, 1)).toBe(title);
    expect(step(kind, next, -1)).toBe(title);
  });

  it('escapes only the token after a backslash, like moment', () => {
    const k = { ...weekly, format: 'YYYY-MM-DD \\WWWW' };
    for (const locale of ['en', 'de']) {
      useLocale(locale);
      const m = startOf(k, day('2025-12-28'));
      expect(iso(m)).toBe('2025-12-22');
      expect(formatTitle(k, m)).toBe('2025-12-22 WW52');
      expect(validateKind(k, day('2025-12-28'))).toBeNull();
    }
    useLocale('en');
    expect(iso(startOf({ ...weekly, format: 'gggg-\\Www' }, day('2026-09-08')))).toBe('2026-09-06');
  });

  it('ignores bracketed literals when choosing the week start', () => {
    expect(iso(startOf({ ...weekly, format: '[Week GG] gggg-[W]ww' }, day('2026-09-08')))).toBe('2026-09-06');
    expect(iso(startOf({ ...weekly, format: '[week] GGGG-[w]WW' }, day('2026-09-08')))).toBe('2026-09-07');
  });
});

describe('startOf', () => {
  it('snaps to locale week start (Sunday under en)', () => {
    expect(iso(startOf(weekly, day('2026-09-08')))).toBe('2026-09-06');
  });
  it('snaps to the season grid', () => {
    expect(iso(startOf(season, day('2026-02-14')))).toBe('2025-12-01');
    expect(iso(startOf(season, day('2026-11-30')))).toBe('2026-09-01');
    expect(iso(startOf(season, day('2026-12-01')))).toBe('2026-12-01');
  });
  it('snaps quarters', () => {
    expect(iso(startOf(quarterly, day('2026-05-20')))).toBe('2026-04-01');
  });
  it('maps months to label indices', () => {
    expect([12, 1, 2, 3, 6, 9, 11].map((m) => labelIndex(season, m))).toEqual([0, 0, 0, 1, 2, 3, 3]);
  });
});

describe('targetPath', () => {
  it('joins folder and title', () => {
    expect(targetPath(daily, day('2026-09-07'))).toBe('P/Daily/2026-09-07.md');
  });
  it('handles the vault root and stray slashes', () => {
    expect(targetPath({ ...daily, folder: '' }, day('2026-09-07'))).toBe('2026-09-07.md');
    expect(targetPath({ ...daily, folder: 'P/Daily/' }, day('2026-09-07'))).toBe('P/Daily/2026-09-07.md');
  });
  it('supports formats with subfolders', () => {
    expect(targetPath({ ...daily, format: 'YYYY/MM/YYYY-MM-DD' }, day('2026-09-07'))).toBe('P/Daily/2026/09/2026-09-07.md');
  });
});

describe('validateKind', () => {
  const now = day('2026-09-07');
  it('accepts the built-ins and the season kind', () => {
    for (const k of [daily, weekly, monthly, quarterly, yearly, season]) expect(validateKind(k, now)).toBeNull();
  });
  it('rejects label sets that do not cover a year', () => {
    expect(validateKind({ ...season, labels: ['A', 'B', 'C'] }, now)).toMatch(/12 months/);
  });
  it('rejects bad steps, anchors and formats', () => {
    expect(validateKind({ ...season, step: 0 }, now)).toMatch(/Step/);
    expect(validateKind({ ...season, anchorMonth: 13 }, now)).toMatch(/Anchor/);
    expect(validateKind({ ...daily, format: '' }, now)).toMatch(/required/);
    expect(validateKind({ ...season, format: 'YY-{label}', labels: [] }, now)).toMatch(/no labels/);
    expect(validateKind({ ...season, unit: 'week' }, now)).toMatch(/month-based/);
  });
  it('rejects formats that do not round-trip', () => {
    expect(validateKind({ ...daily, format: 'MM' }, now)).toMatch(/round-trip/);
  });

  it.each([1, 2, 3, 4, 6, 12])('accepts month step %i', (n) => {
    expect(validateKind({ ...monthly, step: n }, now)).toBeNull();
  });
  it.each([5, 8, 18, 24])('rejects month step %i, which cannot tile a year', (n) => {
    expect(validateKind({ ...monthly, step: n }, now)).toMatch(/divide a year/);
  });
  it('accepts steps above 1 on other units', () => {
    const fortnight: PeriodKind = { ...weekly, step: 2 };
    for (const k of [fortnight, { ...daily, step: 5 }, { ...quarterly, step: 2 }, { ...yearly, step: 5 }]) expect(validateKind(k, now)).toBeNull();
    expect(step(fortnight, step(fortnight, '2025-W52', 1), -1)).toBe('2025-W52');
  });

  it.each([
    { labels: ['A', 'B', 'A', 'B'], reason: /unique/ },
    { labels: ['Fall', 'Winter', 'fall', 'Spring'], reason: /unique/ },
    { labels: ['Winter', 'Spring/Summer', 'Fall', 'Rest'], reason: /must not contain/ },
    { labels: ['Winter', 'Spring', 'Summer?', 'Fall'], reason: /must not contain/ },
    { labels: ['Winter', ' ', 'Summer', 'Fall'], reason: /blank/ },
  ])('rejects labels $labels', ({ labels, reason }) => {
    expect(validateKind({ ...season, labels }, now)).toMatch(reason);
  });

  it.each(['GGGG-[W]ww', 'gggg-[W]WW', 'gggg-[W]ww-E', 'YYYY-[W]WW', 'YYYY-[W]ww', '[W]WW'])('rejects week-year mix %s', (format) => {
    expect(validateKind({ ...weekly, format }, now)).toMatch(/gggg.*GGGG/);
  });
  it.each(['GGGG-[W]WW', '[Week WW] gggg-[W]ww', 'YYYY/gggg-[W]ww', 'YYYY-MM-DD', 'YYYY-MM-DD [W]WW'])('accepts weekly format %s', (format) => {
    for (const locale of ['en', 'de']) {
      useLocale(locale);
      expect(validateKind({ ...weekly, format }, day('2025-12-28'))).toBeNull();
    }
  });

  it.each(['YYYY[:]MM[:]DD', '[.]YYYY-MM-DD', 'YYYY/[..]/YYYY-MM-DD', 'YYYY//YYYY-MM-DD', '/YYYY-MM-DD', 'YYYY-MM-DD[?]'])('rejects unsafe path %s', (format) => {
    expect(validateKind({ ...daily, format }, now)).toMatch(/not a safe note path/);
  });

  it('rejects formats that only work in the current year', () => {
    expect(validateKind({ ...daily, format: 'MM-DD' }, moment())).toMatch(/round-trip/);
    expect(validateKind({ ...daily, format: 'YYYY-[W]WW-E' }, now)).toMatch(/round-trip/);
  });

  it.each([
    { date: '2068-07-01', usable: true },
    { date: '2068-12-01', usable: false }, // next is 2069, which YY reads as 1969
    { date: '1970-03-01', usable: true },
    { date: '1969-03-01', usable: false }, // previous is 1968, which YY reads as 2068
  ])('checks the neighbors of $date against the two-digit year range', ({ date, usable }) => {
    const reason = validateKind(season, day(date));
    if (usable) expect(reason).toBeNull();
    else expect(reason).toMatch(/round-trip/);
  });

  it.each(['en', 'de'])('keeps supported formats reversible in %s', (locale) => {
    useLocale(locale);
    const formats = [
      daily, weekly, isoWeekly, monthly, quarterly, yearly, season,
      { ...daily, format: 'YYYY/MM/YYYY-MM-DD' }, { ...daily, format: 'YYYY/MMMM/dddd, D MMMM YYYY' }, { ...daily, format: 'YYYY/MMM YYYY/YYYY-MM-DD ddd' },
      { ...daily, format: '[Day of W and {label}] YYYY-MM-DD' }, { ...monthly, format: 'YYYY/MMMM YYYY' },
    ];
    for (const kind of formats) {
      for (const date of ['2028-02-29', '2025-12-28', '2025-12-31', '2026-01-01', '2026-03-31']) {
        expect(validateKind(kind, day(date)), `${kind.format} on ${date}`).toBeNull();
      }
    }
  });

  it.each([
    'YYYY-MM-DD/[CON]', 'YYYY/[nul]/YYYY-MM-DD', 'YYYY/[Aux.x]/YYYY-MM-DD', '[LPT1]/YYYY-MM-DD',
    'YYYY-MM-DD[\u0000]', 'YYYY[\t]MM-DD', 'YYYY[.]/YYYY-MM-DD', 'YYYY[ ]/YYYY-MM-DD',
  ])('rejects unsafe path segment %j', (format) => {
    expect(validateKind({ ...daily, format }, now)).toMatch(/not a safe note path/);
  });

  it('rejects a German abbreviated month as a folder, which Windows would shorten', () => {
    useLocale('de');
    expect(validateKind({ ...daily, format: 'YYYY/MMM/YYYY-MM-DD' }, day('2028-02-29'))).toMatch(/"Feb\." ends with a dot/);
  });

  it('rejects an unsafe label before any date reaches it', () => {
    const kind: PeriodKind = { ...season, format: '{label}/YYYY', labels: ['Winter', 'Spring', '..', 'Fall'] };
    expect(validateKind(kind, day('2026-01-15'))).toMatch(/not a safe note path/);
    expect(navigationProblem(kind, day('2026-01-15'))).toMatch(/not a safe note path/);
    expect(validateKind({ ...kind, labels: ['Winter', 'Spring', 'Con', 'Fall'] }, now)).toMatch(/reserved/);
    expect(validateKind({ ...season, labels: ['Winter', 'Con', 'Summer', 'Fall'] }, now)).toBeNull();
  });
});

describe('pathProblem', () => {
  it.each(['P/Daily/2026-09-07.md', 'P/Seasons/26-Con Season.md', 'CONFIG/console.md', 'a b/c.d.md'])('accepts %j', (path) => {
    expect(pathProblem(path)).toBeNull();
  });
  it.each([
    ['P/Daily/CON.md', /reserved/], ['P/nul/2026.md', /reserved/], ['P/com1.txt/x.md', /reserved/],
    ['P/../x.md', /dot/], ['.hidden/x.md', /dot/], ['P/.x.md', /dot/],
    ['P//x.md', /empty|normal/], ['/P/x.md', /empty|normal/], ['', /empty/],
    ['P/a:b.md', /character/], ['P/a\u0000b.md', /character/], ['P/a\\b.md', /character|normal/],
    ['P/trailing./x.md', /end/], ['P/trailing /x.md', /end/],
  ])('rejects %j', (path, reason) => {
    const problem = pathProblem(path);
    expect(problem).toMatch(/not a safe note path/);
    expect(problem).toMatch(reason);
  });
});

describe('navigationProblem', () => {
  const longYears: PeriodKind = { ...yearly, format: 'YY', step: 45 };

  it('checks the actual periods, not the settings samples', () => {
    expect(navigationProblem(longYears, day('2015-06-01'))).toBeNull();
    expect(navigationProblem(longYears, day('2026-06-01'))).toMatch(/round-trip/);
    expect(validateKind(longYears, day('2015-06-01'))).toMatch(/round-trip/);
  });

  it('still rejects a format without a year in the current year', () => {
    const midYear = moment().month(5).date(15);
    expect(navigationProblem({ ...daily, format: 'MM-DD' }, midYear)).toMatch(/round-trip/);
    expect(navigationProblem({ ...daily, format: 'DDDD' }, midYear)).toMatch(/round-trip/);
    expect(navigationProblem({ ...monthly, format: 'MMMM' }, midYear)).toMatch(/round-trip/);
  });

  it('checks the definition first', () => {
    expect(navigationProblem({ ...monthly, step: 5 }, day('2026-01-01'))).toMatch(/divide a year/);
    expect(navigationProblem({ ...weekly, format: 'YYYY-[W]WW' }, day('2026-06-01'))).toMatch(/gggg.*GGGG/);
  });

  it.each([
    { date: '2068-07-01', usable: true },
    { date: '2068-12-01', usable: false },
    { date: '1970-03-01', usable: true },
    { date: '1969-03-01', usable: false },
  ])('checks the neighbors of $date against the two-digit year range', ({ date, usable }) => {
    const reason = navigationProblem(season, day(date));
    if (usable) expect(reason).toBeNull();
    else expect(reason).toMatch(/round-trip/);
  });
});
