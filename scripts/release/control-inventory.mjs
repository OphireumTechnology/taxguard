/**
 * Every button, link, form and field in the released components, with its handler and the API client calls of its file.
 *   node scripts/release/control-inventory.mjs [output.json]
 * Static: it shows what is wired, not that it works. A control "without effect" is a button with no handler that
 * neither submits an enclosing form nor is disabled, or a link with no destination.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const files = execFileSync('git', ['ls-files', 'src/App.tsx', 'src/components/*.tsx', 'src/components/**/*.tsx', 'src/pages/**/*.tsx'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const KINDS = new Set(['button', 'a', 'form', 'input', 'select', 'textarea']);
const rows = [], perFile = [];
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const apis = [...new Set([...text.matchAll(/\bapi\.([a-zA-Z]+\.[a-zA-Z]+)|['"`](\/api\/[a-zA-Z0-9/_-]+)/g)].map(m => m[1] ?? m[2]))].sort();
  const counts = {};
  const visit = (node, inForm) => {
    let form = inForm;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const open = ts.isJsxElement(node) ? node.openingElement : node;
      const tag = open.tagName.getText(source);
      if (KINDS.has(tag)) {
        const attrs = new Map(); let spread = false;
        for (const a of open.attributes.properties) ts.isJsxSpreadAttribute(a) ? (spread = true) : attrs.set(a.name.getText(source), a.initializer?.getText(source) ?? 'true');
        const handler = ['onClick', 'onSubmit', 'onChange', 'onPointerDown', 'onMouseDown', 'onKeyDown', 'action'].find(h => attrs.has(h));
        const type = attrs.get('type')?.replace(/['"{}]/g, '');
        const label = (attrs.get('aria-label') ?? (ts.isJsxElement(node) ? node.children.map(c => c.getText(source)).join(' ').replace(/<[^>]*>/g, ' ') : attrs.get('name') ?? attrs.get('placeholder') ?? '')).replace(/\s+/g, ' ').trim().slice(0, 80);
        const inert = !spread && (tag === 'button' ? !handler && !attrs.has('disabled') && !(inForm && type !== 'button') && !attrs.has('form')
          : tag === 'a' ? !handler && (!attrs.has('href') || /^["']#?["']$/.test(attrs.get('href'))) : false);
        counts[tag] = (counts[tag] ?? 0) + 1;
        rows.push({ file, line: source.getLineAndCharacterOfPosition(open.getStart(source)).line + 1, tag, ...(type ? { type } : {}), label, handler: handler ? attrs.get(handler).replace(/\s+/g, ' ').slice(0, 90) : null, ...(inert ? { withoutEffect: true } : {}) });
      }
      if (tag === 'form') form = true;
    }
    ts.forEachChild(node, child => visit(child, form));
  };
  visit(source, false);
  if (Object.keys(counts).length) perFile.push({ file, ...counts, apis });
}
const inert = rows.filter(r => r.withoutEffect);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ files: perFile.length, controls: rows.length, withoutEffect: inert.length, perFile, rows }) + '\n');
console.log(`${rows.length} controls in ${perFile.length} files; ${inert.length} without effect`);
for (const r of inert) console.log(`  ${path.posix.normalize(r.file)}:${r.line} <${r.tag}> ${r.label}`);
