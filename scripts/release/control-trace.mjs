/**
 * Traces every control of the reachable screens to the requests it can send, and every production route to the
 * database functions it can call, with the TypeScript type checker.
 *   node scripts/release/control-trace.mjs <output directory>
 * Writes controls.csv, routes.csv, functions.csv and summary.json. Static: it proves wiring, not behaviour; the
 * browser, HTTP and database suites prove behaviour. What it cannot resolve is counted, never guessed.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { reachableFiles } from '../frontend/reachability-audit.mjs';
import { productionFunctionCallers } from './production-functions.mjs';

const out = process.argv[2];
if (!out) { console.error('Usage: control-trace.mjs <output directory>'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const config = ts.parseJsonConfigFileContent(ts.readConfigFile('tsconfig.json', ts.sys.readFile).config, ts.sys, '.');
const screens = reachableFiles().filter(f => f.startsWith('src/') && !/\/tests?\//.test(f) && !f.startsWith('src/server/'));
const program = ts.createProgram(['src/main.tsx', 'src/server/productionApp.ts', 'src/server/routeCutover.ts', ...config.fileNames.filter(f => f.endsWith('vite-env.d.ts'))], config.options);
const checker = program.getTypeChecker();
const rel = file => path.relative('.', file.fileName).replace(/\\/g, '/');
const own = node => { const f = rel(node.getSourceFile()); return f.startsWith('src/') && !node.getSourceFile().isDeclarationFile; };
const line = node => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;
const unalias = s => s && s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s;
const symbolOf = node => {
  if (ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node) return unalias(checker.getShorthandAssignmentValueSymbol(node.parent));
  return unalias(checker.getSymbolAtLocation(node));
};
const isFn = n => n && (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isGetAccessor(n));
const strip = n => { while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression?.(n) || ts.isAwaitExpression(n))) n = n.expression; return n; };

// Classes by interface method, so a call through an interface reaches its implementations.
const implementations = new Map(), attributeValues = new Map(), jsxProps = new Map();
for (const source of program.getSourceFiles()) {
  if (source.isDeclarationFile || !own(source)) continue;
  const scan = node => {
    if (ts.isClassDeclaration(node)) for (const h of node.heritageClauses ?? []) for (const t of h.types)
      for (const p of checker.getPropertiesOfType(checker.getTypeAtLocation(t)))
        for (const d of p.declarations ?? []) {
          const member = node.members.find(m => m.name && m.name.getText() === p.name);
          if (member && member !== d) implementations.set(d, [...(implementations.get(d) ?? []), member]);
        }
    if (ts.isJsxAttributes(node)) {
      const type = checker.getContextualType(node);
      if (type) for (const a of node.properties) if (ts.isJsxAttribute(a) && a.initializer && ts.isJsxExpression(a.initializer) && a.initializer.expression)
        for (const d of checker.getPropertyOfType(type, a.name.getText())?.declarations ?? []) if (own(d)) attributeValues.set(d, [...(attributeValues.get(d) ?? []), a.initializer.expression]);
    }
    ts.forEachChild(node, scan);
  };
  scan(source);
}
/** The code a name stands for: function bodies and initialisers, through interfaces and component properties. */
function targets(symbol) {
  const found = [];
  for (const d of symbol?.declarations ?? []) {
    if (!own(d)) continue;
    if (isFn(d) && d.body) found.push(d);
    else if ((ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d) || ts.isPropertyDeclaration(d)) && d.initializer) found.push(ts.isPropertyAssignment(d) || !ts.isObjectBindingPattern(d.name) ? d.initializer : d.initializer);
    else if (ts.isClassDeclaration(d)) { const c = d.members.find(ts.isConstructorDeclaration); if (c?.body) found.push(c); }
    if (implementations.has(d)) found.push(...implementations.get(d));
    if (attributeValues.has(d)) found.push(...attributeValues.get(d));
    if (ts.isBindingElement(d)) { // const { save } = useThing() or ({ onSave }) => ...
      const property = checker.getPropertyOfType(checker.getTypeAtLocation(d.parent), (d.propertyName ?? d.name).getText());
      if (property && property !== symbol) found.push(...targets(property));
      const holder = d.parent.parent;
      if (ts.isVariableDeclaration(holder) && holder.initializer && ts.isArrayBindingPattern(d.parent)) found.push(holder.initializer);
    }
  }
  return found;
}

// ---- Evaluation of request addresses and methods ----
const METHODS = /^(GET|POST|PUT|PATCH|DELETE)$/;
function value(node, env, depth = 0) {
  node = strip(node);
  if (!node || depth > 12) return ':p';
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(s => { const v = value(s.expression, env, depth + 1); return (typeof v === 'string' ? v : ':p') + s.literal.text; }).join('');
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) { const [a, b] = [value(node.left, env, depth + 1), value(node.right, env, depth + 1)]; return (typeof a === 'string' ? a : ':p') + (typeof b === 'string' ? b : ':p'); }
  if (ts.isConditionalExpression(node)) { const a = value(node.whenTrue, env, depth + 1), b = value(node.whenFalse, env, depth + 1); return a === b ? a : { either: [a, b].flatMap(v => v?.either ?? [v]) }; }
  if (ts.isObjectLiteralExpression(node)) {
    const o = {};
    for (const p of node.properties) {
      if (ts.isPropertyAssignment(p) && p.name.getText() === 'method') o.method = value(p.initializer, env, depth + 1);
      if (ts.isShorthandPropertyAssignment(p) && p.name.text === 'method') o.method = value(p.name, env, depth + 1);
      if (ts.isSpreadAssignment(p)) { const v = value(p.expression, env, depth + 1); if (v?.method) o.method = v.method; }
    }
    return o;
  }
  if (ts.isIdentifier(node)) {
    const symbol = symbolOf(node);
    if (env.has(symbol)) return env.get(symbol);
    for (const d of symbol?.declarations ?? []) {
      if (ts.isVariableDeclaration(d) && d.initializer && ts.isIdentifier(d.name)) return value(d.initializer, env, depth + 1);
      if (ts.isParameter(d) && d.initializer) return value(d.initializer, env, depth + 1);
    }
    return ':p';
  }
  if (ts.isCallExpression(node)) {
    const name = node.expression.getText().split('.').pop();
    if (name === 'apiEndpoint') return value(node.arguments[0], env, depth + 1);
    if (name === 'encodeURIComponent' || name === 'String') return ':p';
    for (const t of targets(symbolOf(ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression))) {
      if (!isFn(t)) continue;
      const inner = bind(t, node.arguments, env, depth + 1);
      const result = ts.isBlock(t.body) ? t.body.statements.find(ts.isReturnStatement)?.expression : t.body;
      if (result) return value(result, inner, depth + 1);
    }
  }
  return ':p';
}
function bind(fn, args, env, depth = 0) {
  const inner = new Map(env);
  fn.parameters.forEach((p, i) => { if (ts.isIdentifier(p.name)) inner.set(checker.getSymbolAtLocation(p.name), args?.[i] ? value(args[i], env, depth) : p.initializer ? value(p.initializer, env, depth) : ':p'); });
  return inner;
}
const clean = p => p.replace(/[?#].*$/, '').replace(/[^/]*:p[^/]*/g, ':p').replace(/\/+$/, '');

/** A parameter that takes the place of fetch, as the injectable service clients have. */
const isFetch = node => symbolOf(node)?.declarations?.some(d => ts.isParameter(d) && (d.type?.getText() === 'typeof fetch' || d.initializer?.getText() === 'fetch')) ?? false;

// ---- What a piece of code reaches ----
function reach(start, sink) {
  const seen = new Set();
  const enter = (target, env, depth, args) => {
    const next = isFn(target) ? bind(target, args, env) : env;
    const key = target.pos + target.getSourceFile().fileName + (isFn(target) ? JSON.stringify(target.parameters.map(p => ts.isIdentifier(p.name) ? next.get(checker.getSymbolAtLocation(p.name)) : '')) : '');
    if (seen.has(key) || depth > 25) return;
    seen.add(key);
    walk(isFn(target) ? target.body : target, next, depth + 1);
  };
  const walk = (node, env, depth) => {
    if (!node || ts.isTypeNode(node)) return;
    if (ts.isStringLiteralLike(node)) sink.text(node.text);
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const callee = node.expression, name = callee.getText().split('.').pop();
      if (name === 'fetch' || name === 'sendBeacon' || (ts.isIdentifier(callee) && isFetch(callee))) {
        const address = value(node.arguments[0], env), options = node.arguments[1] ? value(node.arguments[1], env) : {};
        for (const a of address?.either ?? [address]) for (const m of options?.method?.either ?? [options?.method ?? 'GET'])
          sink.request(METHODS.test(m) ? m : name === 'sendBeacon' ? 'POST' : '*', typeof a === 'string' ? clean(a) : ':p', node);
      }
      const symbol = symbolOf(ts.isPropertyAccessExpression(callee) ? callee.name : callee);
      for (const t of targets(symbol)) enter(t, env, depth, node.arguments);
      if (ts.isPropertyAccessExpression(callee)) walk(callee.expression, env, depth); else if (!ts.isIdentifier(callee)) walk(callee, env, depth);
      node.arguments?.forEach(a => walk(a, env, depth));
      return;
    }
    if (ts.isPropertyAccessExpression(node)) { walk(node.expression, env, depth); const s = symbolOf(node.name); for (const t of targets(s)) if (isFn(t)) enter(t, env, depth); return; }
    if (ts.isIdentifier(node)) {
      if (ts.isPropertyAssignment(node.parent) && node.parent.name === node) return;
      const s = symbolOf(node);
      if (s && !env.has(s)) for (const t of targets(s)) enter(t, env, depth);
      return;
    }
    ts.forEachChild(node, child => walk(child, env, depth));
  };
  walk(start, new Map(), 0);
}

// ---- Server: mounted routes and the database functions of each ----
const known = productionFunctionCallers(), routes = [];
const functionsOf = nodes => { const f = new Set(); for (const n of nodes) reach(n, { text: t => { if (known.has(t)) f.add(t); }, request() {} }); return f; };
const VERBS = new Set(['get', 'post', 'put', 'patch', 'delete', 'all']);
const texts = node => { node = strip(node); return ts.isArrayLiteralExpression(node) ? node.elements.map(e => value(e, new Map())) : [value(node, new Map())]; };
function register(scope, receiver, prefix, group, shared) {
  const guards = [...shared];
  const scan = node => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && symbolOf(node.expression.expression) === receiver) {
      const verb = node.expression.name.text, args = [...node.arguments];
      if (verb === 'use') {
        const at = args.length && (ts.isStringLiteralLike(strip(args[0])) || ts.isArrayLiteralExpression(strip(args[0]))) ? texts(args.shift()) : [''];
        for (const a of args) if (!at.some(p => mount(a, prefix + p, group, guards))) guards.push(a);
        return;
      }
      if (VERBS.has(verb) && args.length > 1) {
        for (const p of texts(args[0])) routes.push({ method: verb.toUpperCase(), path: (prefix + (p === '/' ? '' : p)) || '/', group, file: rel(node.getSourceFile()), line: line(node), nodes: args.slice(1), guards });
        return;
      }
    }
    // route('get', '/path', handler): a local helper that registers on the same router.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.arguments.length > 2 && ts.isStringLiteralLike(node.arguments[0]) && VERBS.has(node.arguments[0].text)
      && targets(symbolOf(node.expression)).some(t => isFn(t) && t.body.getText().includes(receiver.name + '['))) {
      routes.push({ method: node.arguments[0].text.toUpperCase(), path: prefix + value(node.arguments[1], new Map()), group, file: rel(node.getSourceFile()), line: line(node), nodes: [...node.arguments].slice(2), guards });
      return;
    }
    if (ts.isCallExpression(node)) node.arguments.forEach((a, i) => {
      if (!ts.isIdentifier(a) || symbolOf(a) !== receiver) return;
      for (const t of targets(symbolOf(ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression)))
        if (isFn(t) && t.parameters[i] && ts.isIdentifier(t.parameters[i].name)) register(t.body, checker.getSymbolAtLocation(t.parameters[i].name), prefix, group, guards);
    });
    ts.forEachChild(node, scan);
  };
  scan(scope);
}
const isRouter = node => /^(I?Router|Express|Application|RequestHandler)\b|^Express$/.test(checker.typeToString(checker.getTypeAtLocation(node)));
/** Registers the routes of a router expression. False when the expression is plain middleware. */
function mount(expression, prefix, group, shared) {
  expression = strip(expression);
  const before = routes.length;
  if (ts.isIdentifier(expression)) {
    const symbol = symbolOf(expression), d = symbol?.valueDeclaration;
    if (!d || !own(d) || !ts.isVariableDeclaration(d)) return false;
    register(d.getSourceFile(), symbol, prefix, group, shared);
    if (routes.length === before && d.initializer) mount(d.initializer, prefix, group, shared);
  } else if (ts.isCallExpression(expression) && ts.isIdentifier(expression.expression)) {
    for (const t of targets(symbolOf(expression.expression))) {
      if (!isFn(t) || !ts.isBlock(t.body)) { if (isFn(t)) mount(t.body, prefix, group, shared); continue; }
      const scan = node => {
        if (isFn(node)) return;
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && /\bRouter\(/.test(node.initializer.getText()) && isRouter(node.name)) register(t.body, checker.getSymbolAtLocation(node.name), prefix, group, shared);
        if (ts.isReturnStatement(node) && node.expression) { const e = strip(node.expression); if (ts.isCallExpression(e)) mount(e, prefix, group, shared); }
        ts.forEachChild(node, scan);
      };
      scan(t.body);
    }
  }
  return routes.length > before;
}
const appFile = program.getSourceFile('src/server/productionApp.ts');
const appFn = appFile.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === 'createProductionApp');
let appSymbol, factories;
const findApp = node => { if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'app') appSymbol ??= checker.getSymbolAtLocation(node.name); ts.forEachChild(node, findApp); };
findApp(appFn); register(appFn.body, appSymbol, '', 'always', []);
const findFactories = node => { if (ts.isVariableDeclaration(node) && node.name.getText() === 'CUTOVER_ROUTER_FACTORIES') factories = strip(node.initializer).arguments[0]; ts.forEachChild(node, findFactories); };
findFactories(appFile);
const cutoverPaths = new Map([...fs.readFileSync('src/server/routeCutover.ts', 'utf8').matchAll(/\{ key: '([^']+)', path: '([^']+)'/g)].map(m => [m[1], m[2]]));
for (const p of factories.properties) { const key = p.name.text; mount(p.initializer.body, cutoverPaths.get(key), key, []); }

const inventory = JSON.parse(fs.readFileSync('docs/development/production-route-inventory.json', 'utf8')).groups;
const kindOf = new Map(inventory.flatMap(g => g.routes.map(r => [r.replace(/(.)\/$/, '$1'), g.kind])));
const unique = new Map();
for (const r of routes) { if (!/^\/(api|webhooks)/.test(r.path) || r.path.includes('*')) continue; r.path = r.path.replace(/(.)\/$/, '$1'); const key = `${r.method} ${r.path}`, first = unique.get(key); if (!first) unique.set(key, r); else first.nodes = [...first.nodes, ...r.nodes]; }
for (const r of unique.values()) { r.functions = functionsOf(r.nodes); r.guardFunctions = functionsOf(r.guards); r.kind = r.group === 'always' ? kindOf.get(`${r.method} ${r.path}`) ?? 'STATELESS' : 'AFTER_RELEASE'; r.controls = 0; r.screens = new Set(); }
const served = [...unique.values()];
const segments = served.map(r => r.path.split('/'));
const match = (method, p) => { const a = p.split('/'); const hits = served.filter((r, i) => (method === '*' || r.method === method || r.method === 'ALL') && segments[i].length === a.length && segments[i].every((s, j) => s === a[j] || s.startsWith(':') || a[j] === ':p'));
  const exact = hits.filter(r => r.path.split('/').every((s, j) => s === a[j] || (s.startsWith(':') && a[j] === ':p'))); return exact.length ? exact : hits; };

// ---- Screens: every control and every request made without one (on opening a screen) ----
const KINDS = new Set(['button', 'a', 'form', 'input', 'select', 'textarea']), HANDLERS = ['onClick', 'onSubmit', 'onChange', 'onPointerDown', 'onMouseDown', 'onKeyDown', 'onBlur', 'action'];
const requestsOf = node => { const found = new Map(); reach(node, { text() {}, request: (m, p) => { if (/^\/(api|webhooks)(\/|$)/.test(p)) found.set(`${m} ${p}`, match(m, p)); else if (!/^https?:|^\/?[a-z0-9-]+(\.|\/[a-z0-9-]+\.)[a-z]+/i.test(p)) found.set(`${m} UNRESOLVED`, []); } }); return found; };
const controls = [], requested = new Map();
for (const file of screens) {
  const source = program.getSourceFile(file);
  if (!source) continue;
  for (const [request, hits] of requestsOf(source)) { requested.set(request, { hits, files: [...(requested.get(request)?.files ?? []), file] }); for (const r of hits) r.screens.add(file); }
  if (!file.endsWith('.tsx')) continue;
  const visit = (node, form) => {
    let inner = form;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const open = ts.isJsxElement(node) ? node.openingElement : node, tag = open.tagName.getText();
      if (KINDS.has(tag)) {
        const attrs = new Map(); let spread = false;
        for (const a of open.attributes.properties) if (ts.isJsxSpreadAttribute(a)) spread = true; else attrs.set(a.name.getText(), a.initializer);
        const type = attrs.get('type')?.getText().replace(/['"{}]/g, '') ?? (tag === 'button' ? 'submit' : tag === 'input' ? 'text' : '');
        const label = (attrs.get('aria-label')?.getText() ?? (ts.isJsxElement(node) ? node.children.map(c => c.getText()).join(' ').replace(/<[^>]*>/g, ' ') : (attrs.get('name') ?? attrs.get('placeholder') ?? attrs.get('id'))?.getText() ?? '')).replace(/\s+/g, ' ').trim().slice(0, 80);
        const handlers = HANDLERS.filter(h => attrs.has(h)).map(h => attrs.get(h)).filter(Boolean);
        const submits = tag === 'button' && !handlers.length && type === 'submit' && form;
        const requests = new Map(); for (const h of submits ? form : handlers) for (const [k, v] of requestsOf(h)) requests.set(k, v);
        const hits = [...new Set([...requests.values()].flat())];
        for (const r of hits) r.controls++;
        const unserved = [...requests].filter(([k, v]) => !v.length && !k.endsWith('UNRESOLVED')).map(([k]) => k);
        const effect = hits.length ? 'REQUEST' : unserved.length ? 'REQUEST_NOT_SERVED' : [...requests.keys()].length ? 'REQUEST_UNRESOLVED' : tag === 'a' && attrs.has('href') ? 'LINK'
          : submits ? 'SCREEN_STATE' : handlers.length ? 'SCREEN_STATE' : tag === 'form' ? 'NO_HANDLER' : ['input', 'select', 'textarea'].includes(tag) ? (spread || attrs.has('ref') || attrs.has('name') || attrs.has('readOnly') || attrs.has('disabled') ? 'FIELD' : 'NO_HANDLER')
            : spread ? 'SCREEN_STATE' : attrs.has('disabled') ? 'DISABLED' : 'NO_HANDLER';
        controls.push({ file, line: line(open), tag, type, label, effect, routes: hits.map(r => `${r.method} ${r.path}`).sort(), kinds: [...new Set(hits.map(r => r.kind))].sort(), functions: [...new Set(hits.flatMap(r => [...r.functions]))].sort(), unserved });
      }
      if (tag === 'form') inner = HANDLERS.map(h => open.attributes.properties.find(a => ts.isJsxAttribute(a) && a.name.getText() === h)?.initializer).filter(Boolean);
    }
    ts.forEachChild(node, child => visit(child, inner));
  };
  visit(source, null);
}

// ---- Reports ----
const cell = v => { const s = Array.isArray(v) ? v.join(' ; ') : v instanceof Set ? [...v].sort().join(' ; ') : String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (name, head, rows) => fs.writeFileSync(path.join(out, name), [head.join(','), ...rows.map(r => r.map(cell).join(','))].join('\n') + '\n');
csv('controls.csv', ['screen_file', 'line', 'element', 'type', 'label', 'effect', 'production_routes', 'route_state', 'database_functions', 'requests_no_production_route_serves'],
  controls.map(c => [c.file, c.line, c.tag, c.type, c.label, c.effect, c.routes, c.kinds, c.functions, c.unserved]));
const routeRows = served.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
csv('routes.csv', ['method', 'path', 'state', 'group', 'source', 'controls', 'used_by_screen_code', 'database_functions', 'functions_of_its_guards'],
  routeRows.map(r => [r.method, r.path, r.kind, r.group, `${r.file}:${r.line}`, r.controls, r.screens.size ? 'yes' : 'no', r.functions, r.guardFunctions]));
const functions = [...known].map(([name, callers]) => {
  const via = served.filter(r => r.functions.has(name)), guard = served.filter(r => r.guardFunctions.has(name));
  return { name, callers, via, guard, screens: via.some(r => r.screens.size), controls: via.reduce((n, r) => n + r.controls, 0) };
});
csv('functions.csv', ['function', 'reached_by', 'routes', 'controls', 'server_files'], functions.map(f => [f.name, f.controls ? 'CONTROL' : f.screens ? 'SCREEN_LOAD' : f.via.length ? 'ROUTE_ONLY' : f.guard.length ? 'ROUTE_GUARD' : 'NO_ROUTE', f.via.map(r => `${r.method} ${r.path}`), f.controls, f.callers]));
const count = (list, key) => list.reduce((o, x) => { const k = key(x); o[k] = (o[k] ?? 0) + 1; return o; }, {});
const listed = new Set(kindOf.keys()), here = new Set(served.filter(r => r.group === 'always').map(r => `${r.method} ${r.path}`));
const summary = { screenFiles: screens.length, controls: controls.length, controlEffects: count(controls, c => c.effect), routes: served.length, routeStates: count(served, r => r.kind),
  routesWithoutScreen: count(served.filter(r => !r.screens.size), r => r.kind), productionFunctions: known.size, functionsReachedBy: count(functions, f => f.controls ? 'CONTROL' : f.screens ? 'SCREEN_LOAD' : f.via.length ? 'ROUTE_ONLY' : f.guard.length ? 'ROUTE_GUARD' : 'NO_ROUTE'),
  inventoryRoutesNotTraced: [...listed].filter(r => !here.has(r)), tracedRoutesNotInInventory: [...here].filter(r => !listed.has(r) && r.split(' ')[1].startsWith('/api')) };
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1) + '\n');
console.log(JSON.stringify(summary, null, 1));
