import type { Settings } from '../settings/model';

const EMOJI_CLASS = 'phc-arrows-emoji';

/** A CSS string literal for `content:` (custom properties carry the quotes). */
const cssString = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * Arrow style is published as body state so the stylesheet applies it to callouts that are
 * already rendered (and to Live Preview clones) without a re-render. Called per window document.
 */
export function applyBodyState(body: HTMLElement, settings: Settings): void {
  body.classList.toggle(EMOJI_CLASS, settings.arrowStyle === 'emoji');
  body.style.setProperty('--phc-emoji-prev', cssString(settings.emojiPrev));
  body.style.setProperty('--phc-emoji-next', cssString(settings.emojiNext));
}

export function clearBodyState(body: HTMLElement): void {
  body.classList.remove(EMOJI_CLASS);
  body.style.removeProperty('--phc-emoji-prev');
  body.style.removeProperty('--phc-emoji-next');
}
