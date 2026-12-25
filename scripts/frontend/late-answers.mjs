/**
 * Finds screens that could show a late answer under the wrong record: an effect that asks the server again when something
 * changes (a client, a year, a filter) and stores the answer without checking that it is still wanted.
 *   node scripts/frontend/late-answers.mjs
 * It reads the code only. A name such as wanted(), latest or aborted counts as a check, so it finds a forgotten check,
 * not a wrong one; src/tests-e2e/22 and 24 hold answers back for real.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const CHECK = /latest|wanted|aborted|cancel|alive|active\b|mounted|\blive\b|stale|\bcurrent\b|ignore|disposed|closed/i;
const resolve = (from, name) => {
  const base = name.startsWith('@/') ? 'src/' + name.slice(2) : name.startsWith('.') ? path.posix.join(path.posix.dirname(from), name) : null;
  return base && ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map(end => base + end).find(file => /\.tsx?$/.test(file) && fs.existsSync(file));
};
export function reachableFiles(entry = 'src/main.tsx') {
  const seen = new Set(), open = [entry];
  while (open.length) {
    const file = open.pop(); if (seen.has(file)) continue; seen.add(file);
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)) { const next = resolve(file, m[1]); if (next) open.push(next); }
  }
  return [...seen];
}
/** Names of the changing things, for every unchecked effect of one file. */
export function uncheckedEffects(text, file = 'x.tsx') {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), named = new Map(), found = [];
  const collect = node => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) named.set(node.name.text, node.initializer.getText(source));
    if (ts.isFunctionDeclaration(node) && node.name) named.set(node.name.text, node.getText(source));
    ts.forEachChild(node, collect);
  };
  collect(source);
  const visit = node => {
    if (ts.isCallExpression(node) && /^(React\.)?useEffect$/.test(node.expression.getText(source)) && node.arguments.length > 1) {
      const deps = node.arguments[1].getText(source).replace(/\s+/g, ' '), body = node.arguments[0].getText(source);
      const called = [...new Set([...body.matchAll(/\b([a-zA-Z]\w*)\(/g)].map(m => m[1]))].filter(name => named.has(name) && !/^set[A-Z]/.test(name));
      const all = [body, ...called.map(name => named.get(name))].join('\n');
      // A useCallback without anything that changes asks the same question every time: no answer can be the wrong one.
      const fixed = deps === '[]' || (called.length > 0 && called.every(name => /\[\s*\]\s*\)$/.test(named.get(name))) && !/\.then\(|\bawait\b/.test(body));
      if (!fixed && /\.then\(|\bawait\b/.test(all) && /\bset[A-Z]\w*\(/.test(all) && !CHECK.test(all)) found.push(`${file} ${deps}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
export const audit = () => reachableFiles().filter(f => f.endsWith('.tsx')).flatMap(f => uncheckedEffects(fs.readFileSync(f, 'utf8'), f)).sort();
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(audit().join('\n') || 'none');
