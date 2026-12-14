import { moment } from 'obsidian';
import type { Moment } from '../period/math';

const DATE_FORMAT = 'YYYY-MM-DD';
const TIME_FORMAT = 'HH:mm';

/** `{{date}}`, `{{date:FMT}}`, `{{date+3d:FMT}}`, `{{time}}`, `{{title}}`, `{{yesterday}}`, `{{tomorrow}}`. */
const TOKEN = /{{\s*(date|time|title|yesterday|tomorrow)\s*(?:([+-]\d+)\s*([dwMQym]))?\s*(?::\s*([^}]*?))?\s*}}/g;

const UNIT: Record<string, moment.unitOfTime.DurationConstructor> = {
  d: 'days', w: 'weeks', M: 'months', m: 'months', Q: 'quarters', y: 'years',
};

/**
 * Substitute the core Daily notes / Periodic Notes template tokens. Dates are relative to
 * the period's start; `{{time}}` is the current time. Unknown tokens are left intact
 * (Templater's `<% %>` syntax is untouched and handled separately).
 */
export function renderTemplate(content: string, start: Moment, title: string, now: Moment = moment()): string {
  return content.replace(TOKEN, (_all, name: string, offset?: string, unit?: string, format?: string) => {
    if (name === 'title') return title;
    if (name === 'time') return now.format(format || TIME_FORMAT);
    const base = start.clone();
    if (name === 'yesterday') base.subtract(1, 'day');
    if (name === 'tomorrow') base.add(1, 'day');
    if (offset && unit) base.add(Number(offset), UNIT[unit] ?? 'days');
    return base.format(format || DATE_FORMAT);
  });
}
