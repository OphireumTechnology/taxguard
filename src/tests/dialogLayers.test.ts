import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? (['demo', 'tests', 'tests-db', 'tests-e2e'].includes(e.name) ? [] : files(path.join(dir, e.name))) : e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []);
const sources = files('src').map(file => [file.replace(/\\/g, '/'), fs.readFileSync(file, 'utf8')] as const);
const line = (text: string, index: number) => text.slice(0, index).split('\n').length;

/** Where the opening tag that starts at `index` ends: a ">" inside {…} or quotes does not end it. */
function tagEnd(text: string, index: number) {
  let depth = 0, quote = '';
  for (let i = index; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '{') depth++; else if (c === '}') depth--;
    else if (!depth && (c === '"' || c === "'")) quote = c;
    else if (!depth && c === '>') return i + 1;
  }
  return text.length;
}

/** A layer over the whole screen is a dialog: DialogLayer names it, holds the focus and closes it with Escape. */
it('every full-screen layer of the live screens is a dialog', () => {
  const plain = sources.flatMap(([file, text]) => [...text.matchAll(/fixed inset-0/g)].filter(m => {
    const around = text.slice(Math.max(0, m.index - 300), m.index + 900);
    return !/<DialogLayer|<dialog|role="(?:alert)?dialog"/.test(around);
  }).map(m => `${file}:${line(text, m.index)}`));
  expect(plain).toEqual([]);
});

const buttons = sources.flatMap(([file, text]) => [...text.matchAll(/<button\b/g)].map(m => {
  const end = tagEnd(text, m.index);
  return { at: `${file}:${line(text, m.index)}`, tag: text.slice(m.index, end), inside: text.slice(end, text.indexOf('</button>', end)).trim() };
}));
const iconOnly = /^<[A-Z]\w*\b[^>]*\/>$/;

it('every button that only shows an icon has a name', () => {
  expect(buttons.length).toBeGreaterThan(500);
  expect(buttons.filter(b => iconOnly.test(b.inside) && !/aria-label|title=/.test(b.tag)).map(b => `${b.at} ${b.inside.slice(0, 40)}`)).toEqual([]);
});

it('a button with its own words is not renamed "Close"', () => {
  expect(buttons.filter(b => b.tag.includes('aria-label="Close"') && !iconOnly.test(b.inside)).map(b => `${b.at} ${b.inside.slice(0, 60)}`)).toEqual([]);
});
