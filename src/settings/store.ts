import { debounce } from 'obsidian';
import { normalizeSettings, type Settings } from './model';

/** Pause between attempts to write external settings back over a local write that replaced them. */
const RESTORE_RETRY_MS = 10_000;

const UNREADABLE = 'data.json cannot be read';
const NOTICE = {
  unreadable: `${UNREADABLE}. The plugin keeps its current settings and saves nothing until the file is repaired or deleted.`,
  discarded: 'settings conflict. Loaded the external settings and discarded unsaved edits.',
  kept: 'settings conflict. Kept the external settings. Check your recent edits.',
  notRestored: 'settings conflict. The external settings apply, but data.json still has your last edit. The plugin keeps trying to write it.',
  overwritten: 'settings conflict. A save may have overwritten external changes. Check your settings.',
};

/** Settings until the file was read once. Without knowing the user's choice, the plugin creates no notes. */
export const UNVERIFIED = { createMissing: false };

export interface SettingsFile {
  /** The live settings. The store edits this object in place, as the settings tab does. */
  live: () => Settings;
  /** `Plugin.loadData`: `null` for a missing file, `undefined` for one that cannot be read or parsed. */
  load: () => Promise<unknown>;
  /** `Plugin.saveData`: it also resolves when the write failed. */
  save: (data: unknown) => Promise<void>;
  /** The live settings now have other values, and edits that were not saved are gone. */
  replaced: () => void;
  notify: (message: string) => void;
}

/** One external change callback: the file as it was read then, and the local write it overlapped, if any. */
interface Arrival {
  data: Promise<unknown>;
  before: string | undefined;
  writing: string | undefined;
}

/**
 * The settings and the rules for replacing `data.json`.
 *
 * Every write is read back, because Obsidian hides write errors. The file is only replaced while it
 * is missing or holds the content the plugin last dealt with (`known`). All work runs in one queue.
 */
export class SettingsStore {
  /** The last settings read from the file or confirmed in it. */
  private verified: unknown = UNVERIFIED;
  /** The content a save may replace, as JSON. It differs from `verified` while a local write covers external settings. */
  private known: string | undefined;
  /** The write an external callback can overlap. */
  private writing: string | undefined;
  /** A write whose readback failed, or whose overlap still needs a readable file to resolve. */
  private pending: { json: string; captured?: unknown } | undefined;
  /** A submitted edit. Once a write was attempted, only the file it tried to replace permits a retry. */
  private blocked: { json: string; previous?: string } | undefined;
  private arrivals: Arrival[] = [];
  private queue: Promise<void> = Promise.resolve();
  /** Whether the user knows that the file cannot be read. */
  private warned = false;
  private unloaded = false;
  private readonly retryRestore = debounce(() => { this.enqueue('reload').catch(() => undefined); }, RESTORE_RETRY_MS);

  constructor(private readonly file: SettingsFile) {}

  /** A copy of the last verified settings. The tab restores from here when a field turns invalid. */
  get saved(): Settings {
    return normalizeSettings(this.verified);
  }

  /** Whether an external change is still being read and may replace the settings. */
  get reloading(): boolean {
    return this.arrivals.length > 0;
  }

  async load(): Promise<void> {
    const data = await this.read();
    if (data === undefined) this.warnUnreadable();
    else this.adopt(data);
  }

  /** Save the settings as they are when the queue reaches this call. Rejects when they did not reach the file. */
  save(): Promise<void> {
    return this.enqueue('save');
  }

  private enqueue(reason: 'save' | 'reload'): Promise<void> {
    const job = this.queue.then(() => this.sync(reason));
    this.queue = job.catch(() => undefined).then(() => {
      if (!this.unloaded && (this.mustRestore || this.pending?.captured !== undefined)) this.retryRestore();
      else this.retryRestore.cancel();
    });
    return job;
  }

  /** Read at once: a write in progress can replace the external settings at any moment. */
  async externalChange(): Promise<void> {
    this.arrivals.push({ data: this.read(), before: this.known, writing: this.writing });
    try {
      await this.enqueue('reload');
    } catch {
      // An edit that failed again was reported when it was made.
      if (this.mustRestore) this.file.notify(NOTICE.notRestored);
    }
  }

  unload(): void {
    this.unloaded = true;
    this.retryRestore.cancel();
  }

  private get mustRestore(): boolean {
    return this.known !== undefined && JSON.stringify(this.verified) !== this.known;
  }

  /** An unreadable check tells us nothing. A deletion or a different file ends the retry. */
  private cancelRetryIfChanged(data: unknown): void {
    if (!this.blocked || data === undefined) return;
    const { previous } = this.blocked;
    if (data === null || (previous !== undefined && JSON.stringify(data) !== previous)) this.blocked = undefined;
  }

  /** Apply external changes, then write unsaved edits or the external settings a local write replaced. */
  private async sync(reason: 'save' | 'reload'): Promise<void> {
    while (!this.unloaded) {
      await this.applyArrivals();
      const snapshot = normalizeSettings(this.file.live());
      const json = JSON.stringify(snapshot);
      // Reloads and recovery retries must leave any newer typing to the tab's debounce.
      if (this.blocked?.json !== json) this.blocked = undefined;
      const edited = (reason === 'save' || this.blocked !== undefined) && json !== JSON.stringify(this.saved);
      if (!edited && !this.mustRestore) return;

      // The file can change before Obsidian delivers the external change callback.
      const current = this.pending ? undefined : await this.read();
      if (this.unloaded) return;
      this.cancelRetryIfChanged(current);
      if (reason === 'reload' && edited && json !== JSON.stringify(normalizeSettings(this.file.live()))) {
        this.blocked = undefined;
      }
      if (this.reloading) continue;
      if (current === undefined) {
        if (reason === 'save' && edited) this.blocked ??= { json };
        this.warned = true;
        throw new Error(UNREADABLE);
      }
      if (current === null && this.mustRestore) {
        // Deleting the file also removed the local write we would have replaced.
        this.known = undefined;
        if (!edited) return;
      }
      if (current !== null && JSON.stringify(current) !== this.known) {
        this.adopt(current);
        if (edited) this.file.notify(NOTICE.discarded);
        return;
      }
      if (reason === 'reload' && edited && !this.blocked) continue;
      this.blocked = undefined;
      return this.write(edited ? snapshot : undefined, current);
    }
  }

  private async write(edit: Settings | undefined, previous: unknown): Promise<void> {
    const data = edit ?? this.verified;
    const json = JSON.stringify(data);
    this.writing = json;
    try {
      const failure = await this.file.save(data).then(() => undefined, (error: unknown) => error);
      const current = await this.read();
      const found = JSON.stringify(current);
      if (found === json) {
        this.confirm(data, json);
      } else if (current === undefined) {
        // Only a submitted edit can retry over the exact file it tried to replace.
        this.pending = { json };
        if (edit) this.blocked = { json, previous: JSON.stringify(previous) };
        this.warned = true;
        throw new Error(UNREADABLE);
      } else if (current === null || found === JSON.stringify(previous)) {
        throw failure instanceof Error ? failure : new Error('data.json was not written');
      } else {
        this.adopt(current);
        this.file.notify(NOTICE.kept);
      }
    } finally {
      this.writing = undefined;
    }
  }

  private async applyArrivals(): Promise<void> {
    while (this.arrivals.length || this.pending) {
      const arrivals = [...this.arrivals];
      const seen = await Promise.all(arrivals.map(async ({ data, ...rest }) => ({ ...rest, data: await data })));
      const current = await this.read();
      this.cancelRetryIfChanged(current);
      if (arrivals.length !== this.arrivals.length) continue;
      this.arrivals = [];
      for (const { data } of seen) this.cancelRetryIfChanged(data);

      const overlaps = seen.filter(({ writing }) => writing !== undefined);
      // Only a successful or still unconfirmed write can have replaced a captured edit.
      for (const { data, before, writing } of overlaps) {
        if (writing === undefined || (writing !== this.known && writing !== this.pending?.json)) continue;
        const json = JSON.stringify(data);
        if (data != null && json !== before && json !== writing) this.pending = { json: writing, captured: data };
      }

      if (current === undefined) {
        this.warnUnreadable();
        return;
      }
      const pending = this.pending;
      this.pending = undefined;
      const found = JSON.stringify(current);
      if (pending && found === pending.json) {
        if (pending.captured !== undefined) {
          this.adopt(pending.captured, pending.json);
          this.file.notify(NOTICE.kept);
          continue;
        }
        this.confirm(current, pending.json);
      }
      if (current !== null && found !== this.known) {
        this.adopt(current);
        if (overlaps.length || pending) this.file.notify(NOTICE.kept);
      } else if (overlaps.some(({ data, writing }) => JSON.stringify(data) === writing)) {
        this.file.notify(NOTICE.overwritten);
      }
    }
  }

  /** Confirm our write without discarding edits made while we waited for readback. */
  private confirm(data: unknown, json: string): void {
    this.verified = data;
    this.known = json;
    if (this.blocked?.json === json) this.blocked = undefined;
  }

  private adopt(data: unknown, known: string | undefined = JSON.stringify(data)): void {
    this.blocked = undefined;
    this.verified = data;
    this.known = known;
    Object.assign(this.file.live(), normalizeSettings(data));
    this.file.replaced();
  }

  /** Content that is valid JSON but no settings object counts as unreadable: its defaults would allow creating notes. */
  private async read(): Promise<unknown> {
    const data = await this.file.load().catch(() => undefined);
    if (data === undefined || (data !== null && (typeof data !== 'object' || Array.isArray(data)))) return undefined;
    this.warned = false;
    return data;
  }

  private warnUnreadable(): void {
    if (!this.warned) this.file.notify(NOTICE.unreadable);
    this.warned = true;
  }
}
