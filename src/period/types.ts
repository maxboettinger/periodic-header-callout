/** Calendar unit a period kind steps by. */
export type Unit = 'day' | 'week' | 'month' | 'quarter' | 'year';

export type BuiltinId = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type FolderSource = 'explicit' | 'detected' | 'unset';

/** Discovery order for built-in kinds; also the settings tab order. */
export const BUILTIN_IDS: readonly BuiltinId[] = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];

/** Placeholder in a custom kind's format that stands for the period's label (e.g. a season name). */
export const LABEL_TOKEN = '{label}';

/**
 * A fully resolved period kind: everything the period math and the renderer need.
 * Built-ins fix `unit`/`step`; custom kinds (seasons, fortnights, semesters…) set all of it.
 */
export interface PeriodKind {
  id: string;
  name: string;
  enabled: boolean;
  /** Vault-relative folder. An empty string with an explicit source selects the vault root. */
  folder: string;
  folderSource: FolderSource;
  /** moment format of the note basename; may contain `{label}` for custom kinds. */
  format: string;
  /** Vault path of a template note, '' = none. */
  template: string;
  unit: Unit;
  /** Whole units per period, >= 1. */
  step: number;
  /** 1–12: month in which the first label's period starts (month-based custom kinds only). */
  anchorMonth: number;
  /** One label per step within a year; empty when the format has no `{label}`. */
  labels: string[];
}

/** Same defaults as the Periodic Notes plugin, so titles interoperate with it. */
export const BUILTIN_DEFAULTS: Record<BuiltinId, { name: string; format: string; unit: Unit }> = {
  daily: { name: 'Daily', format: 'YYYY-MM-DD', unit: 'day' },
  weekly: { name: 'Weekly', format: 'gggg-[W]ww', unit: 'week' },
  monthly: { name: 'Monthly', format: 'YYYY-MM', unit: 'month' },
  quarterly: { name: 'Quarterly', format: 'YYYY-[Q]Q', unit: 'quarter' },
  yearly: { name: 'Yearly', format: 'YYYY', unit: 'year' },
};

export function isBuiltinId(id: string): id is BuiltinId {
  return (BUILTIN_IDS as readonly string[]).includes(id);
}
