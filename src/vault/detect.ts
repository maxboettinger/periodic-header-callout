import type { App } from 'obsidian';
import type { BuiltinId } from '../period/types';
import type { Detected } from '../settings/model';

/**
 * The only place that reads other plugins' settings. Both the Periodic Notes plugin's
 * `settings` object and the core Daily notes `instance.options` are undocumented, so every
 * access is shape-checked.
 */
interface AppInternals {
  plugins?: { getPlugin?: (id: string) => unknown };
  internalPlugins?: { getPluginById?: (id: string) => unknown };
}

const record = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined;
const nonEmpty = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function fromPeriodicNotes(app: AppInternals, id: BuiltinId): Detected | undefined {
  const plugin = record(app.plugins?.getPlugin?.('periodic-notes'));
  const kind = record(record(plugin?.settings)?.[id]);
  if (kind?.enabled !== true) return undefined;
  return { folder: nonEmpty(kind.folder), format: nonEmpty(kind.format), template: nonEmpty(kind.template), source: 'Periodic Notes' };
}

function fromCoreDailyNotes(app: AppInternals): Detected | undefined {
  const plugin = record(app.internalPlugins?.getPluginById?.('daily-notes'));
  if (plugin?.enabled !== true) return undefined;
  const options = record(record(plugin.instance)?.options);
  if (!options) return undefined;
  return { folder: nonEmpty(options.folder), format: nonEmpty(options.format), template: nonEmpty(options.template), source: 'Daily notes' };
}

function tryDetect(read: () => Detected | undefined): Detected | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** Folder/format/template for a built-in kind as configured in other plugins, if any. */
export function detectBuiltin(app: App, id: BuiltinId): Detected {
  const internals = app as unknown as AppInternals;
  const periodic = tryDetect(() => fromPeriodicNotes(internals, id));
  if (periodic) return periodic;
  return (id === 'daily' ? tryDetect(() => fromCoreDailyNotes(internals)) : undefined) ?? {};
}
