import type { App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { templaterTrigger } from '../src/vault/templater';
import { fakeApp } from './helpers/fakeApp';

const plugin = (version: unknown = '2.27.0') => ({ getPlugin: () => ({ manifest: { version } }) });

function trigger(extras: Record<string, unknown>) {
  const { app } = fakeApp({}, extras);
  return templaterTrigger(app as unknown as App);
}

describe('templaterTrigger', () => {
  it('distinguishes a missing plugin from an unavailable plugin registry', () => {
    const getPlugin = vi.fn(() => undefined);
    expect(trigger({ plugins: { getPlugin } })).toBe('absent');
    expect(getPlugin).toHaveBeenCalledWith('templater-obsidian');
    expect(trigger({})).toBe('unknown');
  });

  it.each([
    '2.21.0', '2.22.0', '2.22.1', '2.23.0', '2.23.1', '2.24.0', '2.24.1',
    '2.24.2', '2.24.3', '2.25.0', '2.25.1', '2.26.0', '2.27.0',
  ])('reads device-local settings on checked version %s', (version) => {
    const loadLocalStorage = vi.fn(() => ({ trigger_on_file_creation: true }));
    expect(trigger({ plugins: plugin(version), loadLocalStorage })).toBe('on');
    expect(loadLocalStorage).toHaveBeenCalledWith('templater-local-settings');
  });

  it.each([null, undefined, {}, { enable_startup_templates: true }, { trigger_on_file_creation: false }])(
    'reports off for valid settings %j without an enabled trigger',
    (settings) => {
      expect(trigger({ plugins: plugin(), loadLocalStorage: () => settings })).toBe('off');
    },
  );

  it.each(['2.20.9', '2.22.2', '2.27.0-beta.1', '2.27.1', 2.27, null])('rejects unchecked version %s', (version) => {
    const loadLocalStorage = vi.fn(() => null);
    expect(trigger({ plugins: plugin(version), loadLocalStorage })).toBe('unknown');
    expect(loadLocalStorage).not.toHaveBeenCalled();
  });

  it.each([false, 'false', [], new Date(0), { trigger_on_file_creation: 'false' }, { trigger_on_file_creation: null }]
    .map((settings) => [settings]))(
    'reports unknown for malformed settings %j',
    (settings) => {
      expect(trigger({ plugins: plugin(), loadLocalStorage: () => settings })).toBe('unknown');
    },
  );

  it('reports unknown if the storage API is missing or throws', () => {
    expect(trigger({ plugins: plugin() })).toBe('unknown');
    expect(trigger({ plugins: plugin(), loadLocalStorage: () => { throw new Error('Storage unavailable'); } })).toBe('unknown');
  });
});
