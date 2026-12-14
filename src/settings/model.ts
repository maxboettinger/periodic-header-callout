import { BUILTIN_DEFAULTS, BUILTIN_IDS, type BuiltinId, type PeriodKind, type Unit } from '../period/types';

export type ArrowStyle = 'icon' | 'emoji';
export type FolderMode = 'inherit' | 'root' | 'path';
export const UNITS: readonly Unit[] = ['day', 'week', 'month', 'quarter', 'year'];

/** Per built-in kind. Empty format and template fields defer to the effective defaults. */
export interface BuiltinOverride {
  enabled: boolean;
  folderMode: FolderMode;
  folder: string;
  format: string;
  template: string;
}

/** A user-defined kind; `labels` is comma-separated in the UI. */
export interface CustomKindSettings {
  id: string;
  name: string;
  enabled: boolean;
  folderMode: FolderMode;
  folder: string;
  format: string;
  template: string;
  unit: Unit;
  step: number;
  anchorMonth: number;
  labels: string;
}

export interface Settings {
  arrowStyle: ArrowStyle;
  emojiPrev: string;
  emojiNext: string;
  createMissing: boolean;
  useDetectedTemplates: boolean;
  runTemplaterDirect: boolean;
  builtin: Record<BuiltinId, BuiltinOverride>;
  custom: CustomKindSettings[];
}

/** Values detected from other plugins for a built-in kind (see src/vault/detect.ts). */
export interface Detected {
  folder?: string;
  format?: string;
  template?: string;
  source?: string;
}

const emptyOverride = (): BuiltinOverride => ({ enabled: true, folderMode: 'inherit', folder: '', format: '', template: '' });

export const DEFAULT_SETTINGS: Settings = {
  arrowStyle: 'icon',
  emojiPrev: '⬅️',
  emojiNext: '➡️',
  createMissing: true,
  useDetectedTemplates: false,
  runTemplaterDirect: false,
  builtin: { daily: emptyOverride(), weekly: emptyOverride(), monthly: emptyOverride(), quarterly: emptyOverride(), yearly: emptyOverride() },
  custom: [],
};

/** A blank custom kind for the "Add custom kind" button. */
export const newCustomKind = (): CustomKindSettings => ({
  id: '', name: '', enabled: true, folderMode: 'inherit', folder: '', format: '', template: '',
  unit: 'month', step: 1, anchorMonth: 1, labels: '',
});

const str = (v: unknown, d: string): string => (typeof v === 'string' ? v : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const int = (v: unknown, d: number, min: number, max = Number.MAX_SAFE_INTEGER): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

type FolderSetting = Pick<BuiltinOverride, 'folder' | 'folderMode'>;

function normalizeFolder(raw: Record<string, unknown>, blankMode: 'inherit' | 'root'): FolderSetting {
  const folder = str(raw.folder, '');
  const mode = raw.folderMode;
  if (mode === 'inherit' || mode === 'root' || mode === 'path') return { folder, folderMode: mode };
  return { folder, folderMode: folder.trim() ? 'path' : blankMode };
}

function normalizeOverride(raw: unknown): BuiltinOverride {
  const r = obj(raw);
  return { enabled: bool(r.enabled, true), ...normalizeFolder(r, 'inherit'), format: str(r.format, ''), template: str(r.template, '') };
}

function normalizeCustom(raw: unknown): CustomKindSettings | null {
  const r = obj(raw);
  const name = str(r.name, '').trim();
  if (!name) return null;
  const unit = str(r.unit, 'month');
  return {
    id: str(r.id, ''),
    name,
    enabled: bool(r.enabled, true),
    ...normalizeFolder(r, 'root'),
    format: str(r.format, ''),
    template: str(r.template, ''),
    unit: (UNITS as readonly string[]).includes(unit) ? (unit as Unit) : 'month',
    step: int(r.step, 1, 1),
    anchorMonth: int(r.anchorMonth, 1, 1, 12),
    labels: str(r.labels, ''),
  };
}

function normalizeCustomKinds(raw: unknown[]): CustomKindSettings[] {
  const kinds = raw.map(normalizeCustom).filter((kind): kind is CustomKindSettings => kind !== null);
  const taken = new Set<string>(BUILTIN_IDS);
  // Reserve saved pins before assigning IDs to legacy kinds or named drafts.
  for (const kind of kinds) {
    if (kind.id !== slugify(kind.id) || taken.has(kind.id)) {
      kind.id = '';
    } else {
      taken.add(kind.id);
    }
  }
  for (const kind of kinds) {
    if (!kind.id) kind.id = uniqueId(slugify(kind.name), taken);
  }
  return kinds;
}

/** Validate a persisted settings object (any shape) into a complete `Settings`. */
export function normalizeSettings(raw: unknown): Settings {
  const r = obj(raw);
  const b = obj(r.builtin);
  const style = str(r.arrowStyle, DEFAULT_SETTINGS.arrowStyle);
  const builtin = {} as Record<BuiltinId, BuiltinOverride>;
  for (const id of BUILTIN_IDS) builtin[id] = normalizeOverride(b[id]);
  return {
    arrowStyle: style === 'emoji' ? 'emoji' : 'icon',
    emojiPrev: str(r.emojiPrev, DEFAULT_SETTINGS.emojiPrev) || DEFAULT_SETTINGS.emojiPrev,
    emojiNext: str(r.emojiNext, DEFAULT_SETTINGS.emojiNext) || DEFAULT_SETTINGS.emojiNext,
    createMissing: bool(r.createMissing, DEFAULT_SETTINGS.createMissing),
    useDetectedTemplates: bool(r.useDetectedTemplates, DEFAULT_SETTINGS.useDetectedTemplates),
    runTemplaterDirect: bool(r.runTemplaterDirect, DEFAULT_SETTINGS.runTemplaterDirect),
    builtin,
    custom: normalizeCustomKinds(Array.isArray(r.custom) ? r.custom : []),
  };
}

/** Kind id from a custom kind's name: lowercase, non-alphanumerics collapsed to `-`. */
export function slugify(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'custom';
}

export function parseLabels(labels: string): string[] {
  return labels.split(',').map((l) => l.trim()).filter(Boolean);
}

/**
 * The pin for a confirmed new custom kind, derived from its name the way normalization assigns
 * missing IDs: built-in IDs and the existing rows' pins are taken.
 */
export function allocateCustomId(name: string, existing: readonly Pick<CustomKindSettings, 'id'>[]): string {
  return uniqueId(slugify(name.trim()), new Set<string>([...BUILTIN_IDS, ...existing.map((c) => c.id)]));
}

/** Allocate a pin from a slug, avoiding built-in and reserved custom IDs. */
function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

function resolveFolder(setting: FolderSetting, detected?: string): Pick<PeriodKind, 'folder' | 'folderSource'> {
  if (setting.folderMode === 'root') return { folder: '', folderSource: 'explicit' };
  if (setting.folderMode === 'path' && setting.folder.trim()) {
    return { folder: setting.folder, folderSource: 'explicit' };
  }
  if (setting.folderMode === 'inherit' && detected?.trim()) {
    return { folder: detected, folderSource: 'detected' };
  }
  return { folder: '', folderSource: 'unset' };
}

/** Build the full custom kinds with their saved pins and no provider defaults. */
export function customKinds(settings: Settings): PeriodKind[] {
  return settings.custom.map((c) => ({
    id: c.id,
    name: c.name,
    enabled: c.enabled,
    ...resolveFolder(c),
    format: c.format,
    template: c.template,
    unit: c.unit,
    step: c.step,
    anchorMonth: c.anchorMonth,
    labels: parseLabels(c.labels),
  }));
}

/**
 * Every configured kind, built-ins first. Built-ins can inherit detected folders and formats.
 * A detected template requires opt-in and an empty template override.
 */
export function effectiveKinds(settings: Settings, detect: (id: BuiltinId) => Detected): PeriodKind[] {
  const builtins = BUILTIN_IDS.map((id): PeriodKind => {
    const o = settings.builtin[id];
    const d = detect(id);
    const def = BUILTIN_DEFAULTS[id];
    return {
      id,
      name: def.name,
      enabled: o.enabled,
      ...resolveFolder(o, d.folder),
      format: o.format || d.format || def.format,
      template: o.template || (settings.useDetectedTemplates ? d.template ?? '' : ''),
      unit: def.unit,
      step: 1,
      anchorMonth: 1,
      labels: [],
    };
  });
  return [...builtins, ...customKinds(settings)];
}
