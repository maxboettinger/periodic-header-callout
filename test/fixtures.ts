import { BUILTIN_DEFAULTS, type BuiltinId, type PeriodKind } from '../src/period/types';

export function builtin(id: BuiltinId, overrides: Partial<PeriodKind> = {}): PeriodKind {
  const d = BUILTIN_DEFAULTS[id];
  return {
    id, name: d.name, enabled: true, folder: `P/${d.name}`, folderSource: 'explicit',
    format: d.format, template: '', unit: d.unit, step: 1, anchorMonth: 1, labels: [], ...overrides,
  };
}

export const season: PeriodKind = {
  id: 'season', name: 'Season', enabled: true, folder: 'P/Seasons', folderSource: 'explicit', format: 'YY-{label} [Season]', template: '',
  unit: 'month', step: 3, anchorMonth: 12, labels: ['Winter', 'Spring', 'Summer', 'Fall'],
};

export const ALL_KINDS: PeriodKind[] = [builtin('daily'), builtin('weekly'), builtin('monthly'), builtin('quarterly'), builtin('yearly'), season];
