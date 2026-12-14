import type { App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { effectiveKinds, normalizeSettings } from '../src/settings/model';
import { detectBuiltin } from '../src/vault/detect';

const withPeriodic = (settings: unknown) => ({ plugins: { getPlugin: (id: string) => (id === 'periodic-notes' ? { settings } : undefined) } }) as unknown as App;
const withCore = (options: unknown, enabled = true) =>
  ({ internalPlugins: { getPluginById: (id: string) => (id === 'daily-notes' ? { enabled, instance: { options } } : undefined) } }) as unknown as App;

describe('detectBuiltin', () => {
  it('reads Periodic Notes, treating empty strings as unset', () => {
    const app = withPeriodic({ weekly: { enabled: true, format: '', folder: 'P/Weekly', template: 'T/weekly.md' } });
    expect(detectBuiltin(app, 'weekly')).toEqual({ folder: 'P/Weekly', format: undefined, template: 'T/weekly.md', source: 'Periodic Notes' });
    expect(detectBuiltin(app, 'monthly')).toEqual({});
  });
  it.each([{}, { enabled: false }, { enabled: 'true' }])('falls back to core Daily notes for non-enabled Periodic Notes kinds (%j)', (flags) => {
    const kind = { ...flags, folder: 'X' };
    const app = { ...withPeriodic({ daily: kind, weekly: kind }), ...withCore({ folder: 'Journal', format: 'DD.MM.YYYY' }) } as App;
    expect(detectBuiltin(app, 'daily')).toEqual({ folder: 'Journal', format: 'DD.MM.YYYY', template: undefined, source: 'Daily notes' });
    expect(detectBuiltin(app, 'weekly')).toEqual({});
  });
  it('prefers an enabled Periodic Notes kind over core Daily notes', () => {
    const app = { ...withPeriodic({ daily: { enabled: true, folder: 'Periodic' } }), ...withCore({ folder: 'Core' }) } as App;
    expect(detectBuiltin(app, 'daily')).toMatchObject({ folder: 'Periodic', source: 'Periodic Notes' });
  });
  it('leaves a blank provider folder unset even when Obsidian has a named default', () => {
    const getNewFileParent = vi.fn(() => ({ path: 'Inbox' }));
    const app = { ...withCore({ folder: '  ', format: 'DD.MM.YYYY' }), fileManager: { getNewFileParent } } as unknown as App;
    const settings = normalizeSettings(JSON.parse(JSON.stringify(normalizeSettings({}))));
    const daily = effectiveKinds(settings, (id) => detectBuiltin(app, id)).find((k) => k.id === 'daily');
    expect(daily).toMatchObject({ folder: '', folderSource: 'unset', format: 'DD.MM.YYYY' });
    expect(getNewFileParent).not.toHaveBeenCalled();
  });
  it('ignores the beta calendar store and keeps manual settings', () => {
    const app = withPeriodic({ subscribe: () => ({ calendarSets: [{ daily: { enabled: true, folder: 'Beta' } }] }) });
    const settings = normalizeSettings({ builtin: { daily: { folder: 'Manual', format: 'DD-MM-YYYY', template: 'Templates/Manual' } } });
    expect(detectBuiltin(app, 'daily')).toEqual({});
    expect(effectiveKinds(settings, (id) => detectBuiltin(app, id))[0]).toMatchObject({
      folder: 'Manual', folderSource: 'explicit', format: 'DD-MM-YYYY', template: 'Templates/Manual',
    });
  });
  it('ignores a disabled core plugin and malformed shapes', () => {
    expect(detectBuiltin(withCore({ folder: 'J' }, false), 'daily')).toEqual({});
    expect(detectBuiltin(withCore(null), 'daily')).toEqual({});
    const coreWithoutFlag = { internalPlugins: { getPluginById: () => ({ instance: { options: { folder: 'J' } } }) } } as unknown as App;
    expect(detectBuiltin(coreWithoutFlag, 'daily')).toEqual({});
    expect(detectBuiltin(withPeriodic('nope'), 'daily')).toEqual({});
    expect(detectBuiltin({} as App, 'daily')).toEqual({});
    expect(detectBuiltin({ plugins: { getPlugin: () => { throw new Error('boom'); } } } as unknown as App, 'daily')).toEqual({});
  });

  it('falls back to core Daily notes when the Periodic Notes lookup throws', () => {
    const app = { ...withCore({ folder: 'Journal' }), plugins: { getPlugin: () => { throw new Error('boom'); } } } as unknown as App;
    expect(detectBuiltin(app, 'daily')).toMatchObject({ folder: 'Journal', source: 'Daily notes' });
  });
});
