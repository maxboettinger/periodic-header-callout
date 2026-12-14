import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, allocateCustomId, customKinds, effectiveKinds, newCustomKind, normalizeSettings, parseLabels, slugify, type Settings } from '../src/settings/model';

const noDetect = () => ({});
const reload = (settings: Settings): Settings => normalizeSettings(JSON.parse(JSON.stringify(settings)));

describe('normalizeSettings', () => {
  it('returns defaults for empty or garbage input', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ arrowStyle: 'wat', emojiPrev: 7, createMissing: 'yes', builtin: 3, custom: 'x' })).toEqual(DEFAULT_SETTINGS);
  });
  it('keeps valid values and drops nameless custom kinds', () => {
    const s = normalizeSettings({
      arrowStyle: 'emoji', emojiPrev: '<', createMissing: false,
      builtin: { daily: { enabled: false, folder: 'D' } },
      custom: [{ name: ' Season ', unit: 'month', step: 3.2, anchorMonth: 14, labels: 'a, b' }, { name: '' }, { name: 'Odd', unit: 'fortnight', step: 0 }],
    });
    expect(s.arrowStyle).toBe('emoji');
    expect(s.emojiPrev).toBe('<');
    expect(s.createMissing).toBe(false);
    expect(s.builtin.daily).toEqual({ enabled: false, folderMode: 'path', folder: 'D', format: '', template: '' });
    expect(s.builtin.weekly.enabled).toBe(true);
    expect(s.custom).toHaveLength(2);
    expect(s.custom[0]).toMatchObject({ name: 'Season', step: 3, anchorMonth: 12, labels: 'a, b' });
    expect(s.custom[1]).toMatchObject({ name: 'Odd', unit: 'month', step: 1 });
  });

  it('preserves legacy settings and pins after rename and deletion', () => {
    const raw = {
      arrowStyle: 'emoji', emojiPrev: '◀️', emojiNext: '▶️', createMissing: false,
      builtin: { daily: { enabled: false, template: 'Templates/Daily' } },
      custom: [
        { name: 'Season', enabled: false },
        { name: 'Season', format: 'YY-{label} [Season]', anchorMonth: 12, step: 3, labels: 'Winter, Spring, Summer, Fall' },
      ],
    };
    const original = JSON.stringify(raw);
    const settings = normalizeSettings(raw);
    expect(customKinds(settings).map(({ id, enabled }) => ({ id, enabled }))).toEqual([
      { id: 'season', enabled: false },
      { id: 'season-2', enabled: true },
    ]);

    settings.custom.shift();
    const idsAfterDeletingFirst = customKinds(reload(settings)).map(({ id }) => id);
    expect(idsAfterDeletingFirst).toEqual(['season-2']);

    settings.custom[0]!.name = 'Quarterly season';
    const reloaded = reload(settings);
    expect(reloaded.createMissing).toBe(false);
    expect(reloaded).toMatchObject({ arrowStyle: 'emoji', emojiPrev: '◀️', emojiNext: '▶️' });
    expect(effectiveKinds(reloaded, noDetect)[0]).toMatchObject({ enabled: false, template: 'Templates/Daily' });
    expect(customKinds(reloaded)[0]).toMatchObject({
      id: 'season-2', name: 'Quarterly season', format: 'YY-{label} [Season]',
      anchorMonth: 12, step: 3, labels: ['Winter', 'Spring', 'Summer', 'Fall'],
    });
    expect(JSON.stringify(raw)).toBe(original);
  });

  it('reserves persisted IDs before assigning new ones and repairs collisions', () => {
    const settings = normalizeSettings({
      custom: [
        { name: 'Season' },
        { name: 'Renamed', id: 'season' },
        { name: '季節' },
        { name: '季節' },
        { name: 'Copied', id: 'season' },
        { name: 'Daily', id: 'daily' },
      ],
    });
    expect(customKinds(settings).map(({ id }) => id)).toEqual([
      'season-2', 'season', 'custom', 'custom-2', 'copied', 'daily-2',
    ]);
    expect(reload(settings)).toEqual(settings);
  });

  it('round-trips both opt-ins independently', () => {
    const settings = normalizeSettings({ useDetectedTemplates: true, runTemplaterDirect: false });
    expect(reload(settings)).toEqual(settings);
    expect(settings).toMatchObject({ useDetectedTemplates: true, runTemplaterDirect: false });
    expect(reload(normalizeSettings({ runTemplaterDirect: true }))).toMatchObject({
      useDetectedTemplates: false, runTemplaterDirect: true,
    });
    expect(normalizeSettings({ useDetectedTemplates: 'true', runTemplaterDirect: 1 })).toMatchObject({
      useDetectedTemplates: false, runTemplaterDirect: false,
    });
  });
});

describe('slugify / parseLabels', () => {
  it('slugifies names', () => {
    expect(slugify('Season')).toBe('season');
    expect(slugify('  Life Period! ')).toBe('life-period');
    expect(slugify('***')).toBe('custom');
  });
  it('allocates a confirmed kind\'s pin past built-in and saved IDs', () => {
    expect(allocateCustomId(' Season ', [])).toBe('season');
    expect(allocateCustomId('Season', [{ id: 'season' }, { id: 'season-2' }])).toBe('season-3');
    expect(allocateCustomId('Daily', [])).toBe('daily-2');
  });
  it('splits labels', () => {
    expect(parseLabels(' Winter, Spring ,Summer,, Fall ')).toEqual(['Winter', 'Spring', 'Summer', 'Fall']);
  });
});

describe('customKinds / effectiveKinds', () => {
  const settings: Settings = normalizeSettings({
    builtin: { weekly: { folder: 'Override/Weekly', format: '' } },
    custom: [
      { name: 'Season', folder: 'S', format: 'YY-{label} [Season]', unit: 'month', step: 3, anchorMonth: 12, labels: 'Winter, Spring, Summer, Fall' },
      { name: 'Daily', folder: 'Dup' },
      { name: 'season' },
    ],
  });
  it('never lets custom ids collide with built-ins or each other', () => {
    expect(customKinds(settings).map((k) => k.id)).toEqual(['season', 'daily-2', 'season-2']);
  });
  it('merges override, detected and default per field', () => {
    const detect = (id: string) => (id === 'weekly' ? { folder: 'Detected/Weekly', format: 'YYYY-[W]WW', template: 'T.md' } : {});
    const kinds = effectiveKinds(settings, detect);
    const weekly = kinds.find((k) => k.id === 'weekly')!;
    expect(weekly.folder).toBe('Override/Weekly');
    expect(weekly.format).toBe('YYYY-[W]WW');
    expect(weekly.template).toBe('');
    const daily = kinds.find((k) => k.id === 'daily')!;
    expect(daily).toMatchObject({ folder: '', format: 'YYYY-MM-DD', unit: 'day', step: 1 });
    expect(kinds.map((k) => k.id)).toEqual(['daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'season', 'daily-2', 'season-2']);
    expect(kinds.find((k) => k.id === 'season')?.labels).toEqual(['Winter', 'Spring', 'Summer', 'Fall']);
  });

  it.each([false, true])('uses provider templates only with opt-in %s and no override', (useDetectedTemplates) => {
    const s = reload(normalizeSettings({
      useDetectedTemplates,
      builtin: { daily: { template: 'Templates/Manual.md' } },
    }));
    const kinds = effectiveKinds(s, () => ({ template: 'Templates/Detected.md' }));
    expect(kinds.find((k) => k.id === 'daily')?.template).toBe('Templates/Manual.md');
    expect(kinds.find((k) => k.id === 'weekly')?.template).toBe(useDetectedTemplates ? 'Templates/Detected.md' : '');
  });

  it('resolves saved folder modes and keeps inactive paths', () => {
    const s = reload(normalizeSettings({
      builtin: {
        daily: { folder: 'Remember/Daily', folderMode: 'inherit' },
        weekly: { folder: 'Remember/Weekly', folderMode: 'root' },
        monthly: { folder: 'Journal/Monthly', folderMode: 'path' },
      },
      custom: [
        { name: 'Legacy root' },
        { name: 'Legacy path', folder: 'Journal/Legacy' },
        { ...newCustomKind(), name: 'New' },
      ],
    }));
    expect(s.builtin.daily.folder).toBe('Remember/Daily');
    expect(s.builtin.weekly.folder).toBe('Remember/Weekly');
    const folders = effectiveKinds(s, () => ({ folder: 'Detected' })).map(({ id, folder, folderSource }) => ({ id, folder, folderSource }));
    expect(folders).toEqual([
      { id: 'daily', folder: 'Detected', folderSource: 'detected' },
      { id: 'weekly', folder: '', folderSource: 'explicit' },
      { id: 'monthly', folder: 'Journal/Monthly', folderSource: 'explicit' },
      { id: 'quarterly', folder: 'Detected', folderSource: 'detected' },
      { id: 'yearly', folder: 'Detected', folderSource: 'detected' },
      { id: 'legacy-root', folder: '', folderSource: 'explicit' },
      { id: 'legacy-path', folder: 'Journal/Legacy', folderSource: 'explicit' },
      { id: 'new', folder: '', folderSource: 'unset' },
    ]);
  });
  it('keeps disabled kinds in the list (discovery filters them)', () => {
    const s = normalizeSettings({ builtin: { daily: { enabled: false } } });
    expect(effectiveKinds(s, noDetect).find((k) => k.id === 'daily')?.enabled).toBe(false);
  });
});
