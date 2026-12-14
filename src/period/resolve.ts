import { normalizePath } from 'obsidian';
import { discoverPeriod, type DiscoveryFailure, type Resolved } from './discover';
import type { PeriodKind } from './types';

export interface StepTarget extends Resolved {
  status: 'target';
  path: string;
  /** All tied kinds when the destination agrees but the effective templates differ. */
  templateConflict?: readonly PeriodKind[];
}

export type StepResult = StepTarget | DiscoveryFailure;

/** Resolve the optional Markdown extension the same way for lookup and comparison. */
export function templatePath(template: string): string | null {
  if (!template) return null;
  const path = normalizePath(template);
  return /\.md$/i.test(path) ? path : `${path}.md`;
}

export function templateConflictMessage(target: StepTarget): string | undefined {
  if (!target.templateConflict) return;
  const kinds = target.templateConflict.map(({ name, id }) => `${name} (${id})`).join(', ');
  return `These periods use different templates: ${kinds}. Pin one in the callout, for example > [!periodic|${target.kind.id}].`;
}

/** Resolve one adjacent note without querying the vault or changing the configured kind. */
export function resolveStep(
  sourcePath: string, pin: string | undefined, direction: -1 | 1, kinds: PeriodKind[], defaultBase: string,
): StepResult {
  const period = discoverPeriod(sourcePath, pin, kinds, defaultBase);
  if (period.status !== 'matched') return period;
  const target = direction === -1 ? period.previous : period.next;
  const template = templatePath(period.kind.template);
  const differs = period.matchingKinds.some((kind) => templatePath(kind.template) !== template);
  return { status: 'target', kind: period.kind, ...target, templateConflict: differs ? period.matchingKinds : undefined };
}
