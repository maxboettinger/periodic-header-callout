import { moment, normalizePath } from 'obsidian';
import { LABEL_TOKEN, type PeriodKind, type Unit } from './types';

export type Moment = moment.Moment;

const MOMENT_UNIT: Record<Unit, moment.unitOfTime.DurationConstructor> = {
  day: 'days', week: 'weeks', month: 'months', quarter: 'quarters', year: 'years',
};

/**
 * Moment's own format tokenizer (`formattingTokens` plus the localized `L` tokens), led by
 * `{label}`. Brackets and a backslash make one whole token literal: `\\WWWW` is the literal
 * text `WW` followed by the ISO week number.
 */
const FORMAT_TOKEN = /\{label\}|\[[^[]*\]|\\?(?:[Hh]mm(?:ss)?|Mo|MM?M?M?|Do|DDDo|DD?D?D?|ddd?d?|do?|w[o|w]?|W[o|W]?|Qo?|N{1,5}|YYYYYY|YYYYY|YYYY|YY|y{2,4}|yo?|gg(?:ggg?)?|GG(?:GGG?)?|e|E|a|A|hh?|HH?|kk?|mm?|ss?|S{1,9}|x|X|zz?|ZZ?|LTS|LT|LL?L?L?|l{1,4}|.)/gs;

const isLiteral = (token: string): boolean => token.startsWith('[') || token.startsWith('\\');

/** The part of the format that moment reads as tokens, one token per word. */
const tokensOf = (format: string): string => (format.match(FORMAT_TOKEN) ?? []).filter((t) => !isLiteral(t)).join(' ');

/** Moment reads a format with any of these tokens as ISO weeks, which start on Monday in every locale. */
const ISO_WEEK_TOKEN = /GG|W|E/;

const usesLabel = (kind: PeriodKind): boolean => tokensOf(kind.format).includes(LABEL_TOKEN);

/** Index into `kind.labels` for the period that starts in `month` (1–12). */
export function labelIndex(kind: PeriodKind, month: number): number {
  return Math.floor(((month - kind.anchorMonth + 12) % 12) / kind.step);
}

/** Start month (1–12) of the period with label index `idx`. */
function monthOfLabel(kind: PeriodKind, idx: number): number {
  return ((kind.anchorMonth - 1 + idx * kind.step) % 12) + 1;
}

/** Moment escapes literal text with brackets; a label is spliced into the format as one. */
function formatWithLabel(kind: PeriodKind, label: string): string {
  return kind.format.replace(FORMAT_TOKEN, (part) => (part === LABEL_TOKEN ? `[${label}]` : part));
}

/** Moment's strict mode tolerates other capitalization and zero padding, so the comparison does too. */
const sameTitle = (a: string, b: string): boolean => {
  const fold = (title: string): string => title.toLowerCase().replace(/0*(\d+)/g, '$1');
  return fold(a) === fold(b);
};

/**
 * Normalize any date to the start of the period of `kind` that contains it. Weeks start on
 * Monday for ISO week tokens (`GGGG`, `WW`), otherwise on the moment locale's first day
 * (Obsidian's), matching the Periodic Notes plugin. Month-based kinds with `step > 1` snap
 * to the grid defined by `anchorMonth`.
 */
export function startOf(kind: PeriodKind, m: Moment): Moment {
  switch (kind.unit) {
    case 'day': return m.clone().startOf('day');
    case 'week': return m.clone().startOf(ISO_WEEK_TOKEN.test(tokensOf(kind.format)) ? 'isoWeek' : 'week');
    case 'quarter': return m.clone().startOf('quarter');
    case 'year': return m.clone().startOf('year');
    case 'month': {
      const start = m.clone().startOf('month');
      if (kind.step <= 1) return start;
      const offset = ((start.month() + 1 - kind.anchorMonth + 12) % 12) % kind.step;
      return start.subtract(offset, 'months');
    }
  }
}

/**
 * Strictly parse a note title against the kind's format; `null` when it does not match or
 * when its parts disagree. Moment lets the last of two repeated components win, so
 * `2026/03/2026-04-01` only fails once the date is formatted back.
 */
export function parseTitle(title: string, kind: PeriodKind): Moment | null {
  if (!usesLabel(kind)) {
    const m = moment(title, kind.format, true);
    return m.isValid() && sameTitle(m.format(kind.format), title) ? startOf(kind, m) : null;
  }
  // Longest label first so "Late Summer" is not shadowed by "Summer".
  const candidates = kind.labels.map((label, idx) => ({ label, idx })).sort((a, b) => b.label.length - a.label.length);
  for (const { label, idx } of candidates) {
    if (!label) continue;
    const m = moment(title, formatWithLabel(kind, label), true);
    if (!m.isValid()) continue;
    // The format's year tokens describe the period's start year; the label gives its month.
    const start = moment({ year: m.year(), month: monthOfLabel(kind, idx) - 1, day: 1 });
    if (sameTitle(formatTitle(kind, start), title)) return start;
  }
  return null;
}

/** Move a period start by `n` periods (negative = backwards). */
export function shift(kind: PeriodKind, start: Moment, n: number): Moment {
  return startOf(kind, start.clone().add(n * kind.step, MOMENT_UNIT[kind.unit]));
}

/** The note title (basename, or a folder-relative path if the format contains `/`) for a period start. */
export function formatTitle(kind: PeriodKind, start: Moment): string {
  if (!usesLabel(kind)) return start.format(kind.format);
  const label = kind.labels[labelIndex(kind, start.month() + 1)] ?? '';
  return start.format(formatWithLabel(kind, label));
}

/** Keep the assembled path intact so pathProblem can reject unsafe folder segments. */
export function targetPath(kind: PeriodKind, start: Moment, base = normalizePath(kind.folder)): string {
  const prefix = base && base !== '/' ? `${base}/` : '';
  return `${prefix}${formatTitle(kind, start)}.md`;
}

/** Characters that Windows or Android refuse in a file name, and control characters. A slash separates folders. */
// eslint-disable-next-line no-control-regex -- control characters are exactly what this rejects
const UNSAFE_CHARS = /[\\:*?"<>|\u0000-\u001f\u007f]/;
/** Windows device names, also with an extension (`con.md`, `nul.txt`). */
const RESERVED_NAME = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;

/**
 * Why a vault-relative path cannot be a note's path on every platform, or `null` when it can.
 * Pass the whole path including folder and extension, such as {@link targetPath}'s result.
 * Rejects paths that `normalizePath` would change, empty segments, segments starting with a
 * dot (hidden in Obsidian, or `..`), folder segments ending in a dot or space (Windows drops
 * them), Windows device names and characters that Windows, Android or a terminal refuse.
 */
export function pathProblem(path: string): string | null {
  const unsafe = (why: string): string => `"${path}" is not a safe note path: ${why}.`;
  if (!path) return unsafe('it is empty');
  if (UNSAFE_CHARS.test(path)) return unsafe('it contains a control character or one of \\ : * ? " < > |');
  if (normalizePath(path) !== path) return unsafe('it is not in normal form');
  const segments = path.split('/');
  for (const [i, segment] of segments.entries()) {
    if (!segment) return unsafe('it has an empty folder name');
    if (segment.startsWith('.')) return unsafe(`"${segment}" starts with a dot`);
    if (i < segments.length - 1 && /[. ]$/.test(segment)) return unsafe(`folder "${segment}" ends with a dot or space`);
    if (RESERVED_NAME.test((segment.split('.')[0] ?? '').trimEnd())) return unsafe(`"${segment}" is reserved on Windows`);
  }
  return null;
}

/**
 * Two year starts that {@link validateKind} always checks. In 2027 January 1 belongs to the
 * previous ISO year, in 2026 the days before it belong to the next one. Two different years
 * also expose formats without a year, which moment completes with the current one.
 */
const SAMPLE_DATES = ['2026-01-01', '2027-01-01'];

/** A week number only identifies a week together with the week-year of the same convention. */
function weekTokenProblem(format: string): string | null {
  const tokens = tokensOf(format);
  const iso = ISO_WEEK_TOKEN.test(tokens);
  const mixed = iso && /gg|w|e/.test(tokens);
  const hasDate = /[DLl]/.test(tokens);
  const lacksWeekYear = !hasDate && /w/i.test(tokens) && !(iso ? /GG/ : /gg/).test(tokens);
  if (!mixed && !lacksWeekYear) return null;
  return 'Week numbers need their own week-year: use gggg with ww, or GGGG with WW for ISO weeks. Wrap literal text in square brackets.';
}

function labelProblem({ unit, labels, step }: PeriodKind): string | null {
  if (unit !== 'month') return `${LABEL_TOKEN} is only supported for month-based kinds.`;
  if (labels.length === 0) return `Format uses ${LABEL_TOKEN} but no labels are defined.`;
  if (labels.some((l) => !l.trim())) return 'Labels must not be blank.';
  if (labels.some((l) => /[[\]]/.test(l))) return 'Labels must not contain square brackets.';
  if (labels.some((l) => l.includes('/') || UNSAFE_CHARS.test(l))) return 'Labels must not contain / \\ : * ? " < > or |.';
  // Compared without case: two such notes are one file on macOS and Windows.
  if (new Set(labels.map((l) => l.toLowerCase())).size !== labels.length) return 'Labels must be unique.';
  const months = labels.length * step;
  if (months !== 12) return `Labels × step must cover exactly 12 months (currently ${months}).`;
  return null;
}

/** Problem with the note path of one period start, or `null` when it is safe and parses back to that start. */
function titleProblem(kind: PeriodKind, start: Moment): string | null {
  const title = formatTitle(kind, start);
  const unsafe = pathProblem(`${title}.md`);
  if (unsafe) return unsafe;
  const back = parseTitle(title, kind);
  if (back?.isSame(start, 'day')) return null;
  return `Format does not round-trip: "${title}" for ${start.format('YYYY-MM-DD')} parses back to ${back ? back.format('YYYY-MM-DD') : 'nothing'}.`;
}

/** Problem with the definition itself, independent of any date. */
export function definitionProblem(kind: PeriodKind): string | null {
  if (!kind.format.trim()) return 'Format is required.';
  if (!Number.isInteger(kind.step) || kind.step < 1) return 'Step must be a whole number of at least 1.';
  if (!Number.isInteger(kind.anchorMonth) || kind.anchorMonth < 1 || kind.anchorMonth > 12) return 'Anchor month must be between 1 and 12.';
  if (kind.unit === 'month' && 12 % kind.step !== 0) return 'A month step must divide a year evenly: 1, 2, 3, 4, 6 or 12.';
  return (usesLabel(kind) ? labelProblem(kind) : null) ?? (kind.unit === 'week' ? weekTokenProblem(kind.format) : null);
}

/** Problem with the period containing `date` or one of its neighbors. */
function windowProblem(kind: PeriodKind, date: Moment): string | null {
  const start = startOf(kind, date);
  for (const n of [0, -1, 1]) {
    const reason = titleProblem(kind, shift(kind, start, n));
    if (reason) return reason;
  }
  return null;
}

/**
 * Why a kind cannot navigate from the period containing `date`, or `null` when it can. Use it
 * for an actual note before rendering arrows and again before a click writes. Checks the
 * definition, then the period of every label in `date`'s year, then the note paths of the
 * period containing `date` and both neighbors: each must pass {@link pathProblem} and parse
 * back to its own start, so the three paths are distinct as well. In the current year it also
 * checks the period a year earlier, because moment completes a title without a year with the
 * current one.
 */
export function navigationProblem(kind: PeriodKind, date: Moment): string | null {
  const definition = definitionProblem(kind);
  if (definition) return definition;
  if (usesLabel(kind)) {
    for (const idx of kind.labels.keys()) {
      const reason = titleProblem(kind, moment({ year: date.year(), month: monthOfLabel(kind, idx) - 1, day: 1 }));
      if (reason) return reason;
    }
  }
  const window = windowProblem(kind, date);
  if (window) return window;
  return date.year() === moment().year() ? titleProblem(kind, startOf(kind, date.clone().subtract(1, 'year'))) : null;
}

/**
 * Why a kind's settings are unusable, or `null` when they are fine. For the settings UI and
 * for normalizing settings: {@link navigationProblem} from `now`, then the same window around
 * each of {@link SAMPLE_DATES}, so a format that only breaks at New Year is reported at any
 * time of year. A note at another date can still pass {@link navigationProblem} when this
 * fails, for example a two-digit year with a large step.
 */
export function validateKind(kind: PeriodKind, now: Moment = moment()): string | null {
  const reason = navigationProblem(kind, now);
  if (reason) return reason;
  for (const sample of SAMPLE_DATES) {
    const sampleReason = windowProblem(kind, moment(sample, 'YYYY-MM-DD', true));
    if (sampleReason) return sampleReason;
  }
  return null;
}
