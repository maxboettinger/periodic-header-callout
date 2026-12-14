import { moment } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { renderTemplate } from '../src/vault/template';

const start = moment('2026-01-01', 'YYYY-MM-DD', true);
const now = moment('2026-09-07 14:05', 'YYYY-MM-DD HH:mm', true);
const render = (s: string) => renderTemplate(s, start, '2026-01-01', now);

describe('renderTemplate', () => {
  it('substitutes the core tokens', () => {
    expect(render('# {{title}} · {{date}} · {{time}}')).toBe('# 2026-01-01 · 2026-01-01 · 14:05');
  });
  it('honours formats and offsets', () => {
    expect(render('{{date:dddd, MMMM Do}}')).toBe('Thursday, January 1st');
    expect(render('{{date-1d:YYYY-MM-DD}} / {{date+1w}} / {{date+1M:YYYY-MM}} / {{date+1Q:[Q]Q}} / {{date-1y:YYYY}}'))
      .toBe('2025-12-31 / 2026-01-08 / 2026-02 / Q2 / 2025');
    expect(render('{{yesterday}} {{tomorrow:DD}} {{ date : MM }} {{time:HH}}')).toBe('2025-12-31 02 01 14');
  });
  it('leaves unknown tokens and Templater syntax alone', () => {
    expect(render('{{foo}} <% tp.date.now() %> {{date')).toBe('{{foo}} <% tp.date.now() %> {{date');
  });
});
