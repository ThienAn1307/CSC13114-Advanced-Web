import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8');
const root = /:root \{([^}]*)\}/.exec(css)![1]!;
const colors = new Map(
  [...root.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((match) => [match[1]!, match[2]!]),
);

/** WCAG 2.2, relative luminance and contrast ratio. */
function luminance(name: string) {
  const hex = colors.get(name);
  if (!hex) throw new Error(`No colour named --${name}.`);
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(one: string, two: string) {
  const [dark, light] = [luminance(one), luminance(two)].sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

it.each([
  ['on-header', 'header'],
  ['brand-mark', 'header'],
  ['header', 'page'],
  ['header', 'card'],
  ['header', 'soft'],
  ['header', 'code'],
  ['on-action', 'action'],
  ['on-action', 'action-hover'],
  ['action', 'card'],
  ['action', 'page'],
  ['ink', 'page'],
  ['ink', 'card'],
  ['ink', 'soft'],
  ['ink', 'code'],
  ['label', 'card'],
  ['label', 'page'],
  ['label', 'soft'],
  ['label', 'code'],
  ['muted', 'card'],
  ['muted', 'page'],
  ['muted', 'soft'],
  ['muted', 'code'],
  ['soft-ink', 'card'],
  ['soft-ink', 'soft'],
  ['soft-ink', 'soft-hover'],
  ['ok-ink', 'ok'],
  ['waiting-ink', 'waiting'],
  ['error-ink', 'error'],
  ['header-muted', 'header'],
  ['on-header', 'header-hover'],
  ['ink', 'waiting'],
  ['ink', 'error'],
  ['ink', 'ok'],
  ['ink', 'idle'],
  ['action', 'code'],
])('--%s is readable on --%s', (text, background) => {
  expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
});

it('the border of a field stands out from the card', () => {
  expect(contrast('field-line', 'card')).toBeGreaterThanOrEqual(3);
});

it('a colour is written once, in :root, and used by its name', () => {
  expect(css.replace(root, '')).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bwhite\b(?!-)/i);
});

it('the focus ring is visible on the header', () => {
  const ring = /header button:focus-visible \{\s*outline-color: var\(--([\w-]+)\)/.exec(css)?.[1];
  expect(contrast(ring ?? 'action', 'header')).toBeGreaterThanOrEqual(3);
});
