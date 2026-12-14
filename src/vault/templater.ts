import type { App, TFile } from 'obsidian';

interface TemplaterPlugin {
  manifest?: { version?: unknown };
  templater?: { overwrite_file_commands?: (file: TFile, activeFile?: boolean) => Promise<void> };
}

const CHECKED_VERSIONS = new Set([
  '2.21.0', '2.22.0', '2.22.1', '2.23.0', '2.23.1', '2.24.0', '2.24.1',
  '2.24.2', '2.24.3', '2.25.0', '2.25.1', '2.26.0', '2.27.0',
]);

function getTemplaterPlugin(app: App): TemplaterPlugin | null | undefined {
  const plugins = (app as unknown as { plugins?: { getPlugin?: (id: string) => unknown } }).plugins;
  if (typeof plugins?.getPlugin !== 'function') throw new Error('Templater plugin registry is unavailable.');
  return plugins.getPlugin('templater-obsidian') as TemplaterPlugin | null | undefined;
}

/** Read the device-local trigger used by these releases' new-file handler. */
export function templaterTrigger(app: App): 'absent' | 'off' | 'on' | 'unknown' {
  try {
    const plugin = getTemplaterPlugin(app);
    if (plugin === null || plugin === undefined) return 'absent';
    const version = plugin.manifest?.version;
    if (typeof version !== 'string' || !CHECKED_VERSIONS.has(version)) return 'unknown';

    // The local-storage API arrived after the plugin's minimum Obsidian version.
    const storage: { loadLocalStorage?: (key: string) => unknown } = app;
    if (typeof storage.loadLocalStorage !== 'function') return 'unknown';
    const stored = storage.loadLocalStorage('templater-local-settings');
    if (stored === null || stored === undefined) return 'off';
    if (typeof stored !== 'object' || Object.getPrototypeOf(stored) !== Object.prototype) return 'unknown';
    if (!Object.prototype.hasOwnProperty.call(stored, 'trigger_on_file_creation')) return 'off';
    const value = (stored as Record<string, unknown>).trigger_on_file_creation;
    if (typeof value !== 'boolean') return 'unknown';
    return value ? 'on' : 'off';
  } catch {
    return 'unknown';
  }
}

export function hasTemplaterSyntax(content: string): boolean {
  const start = content.indexOf('<%');
  return start !== -1 && content.includes('%>', start + 2);
}

/** Run commands on a new file once the caller has verified the trigger is off. */
export async function applyTemplater(app: App, file: TFile): Promise<boolean> {
  const templater = getTemplaterPlugin(app)?.templater;
  const run = templater?.overwrite_file_commands;
  if (typeof run !== 'function') return false;
  await run.call(templater, file, false);
  return true;
}
