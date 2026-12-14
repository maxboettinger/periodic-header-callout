import { describe, expect, it } from 'vitest';
import { BUILTIN_DEFAULTS, BUILTIN_IDS, isBuiltinId } from '../src/period/types';

describe('period types', () => {
  it('lists the five built-in kinds in discovery order', () => {
    expect(BUILTIN_IDS).toEqual(['daily', 'weekly', 'monthly', 'quarterly', 'yearly']);
  });
  it('uses the Periodic Notes default formats', () => {
    expect(BUILTIN_DEFAULTS.weekly.format).toBe('gggg-[W]ww');
    expect(BUILTIN_DEFAULTS.quarterly.format).toBe('YYYY-[Q]Q');
  });
  it('recognises built-in ids', () => {
    expect(isBuiltinId('daily')).toBe(true);
    expect(isBuiltinId('season')).toBe(false);
  });
});
