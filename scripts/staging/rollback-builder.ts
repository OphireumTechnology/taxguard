/** Builds a rollback script from the real difference a migration makes to a disposable database.
 *
 * Rules every generated script follows:
 *  - It refuses to run (and changes nothing) when it would delete rows the migration did not create.
 *  - It never gives PUBLIC, anon or authenticated any access back, and never turns row level security off.
 *  - It never lowers the client number counter, because issued client numbers must not be issued twice.
 * These deliberate differences are listed by `rollbackDifferences`; anything else it reports is a defect.
 */
export interface Db { query(sql: string): Promise<{ rows: any[] }> }
type Row = Record<string, any>;
export type Snapshot = {
  tables: Record<string, Row>; columns: Record<string, Row>; constraints: Record<string, Row>; indexes: Record<string, Row>;
  functions: Record<string, Row>; triggers: Record<string, Row>; policies: Record<string, Row>; types: Record<string, Row>;
  defaultPrivileges: Record<string, Row>; schemaGrants: Record<string, Row>; data: Record<string, Record<string, string>>;
};
const BROWSER = new Set(['PUBLIC', 'anon', 'authenticated']);
/** Rows here are never removed or lowered: a client number that was issued stays issued. */
const RETAINED_DATA = new Set(['taxguard_client_id_sequence']);
export const ident = (name: string) => /^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`;
const literal = (value: string) => `'${value.replace(/'/g, "''")}'`;
const pub = (name: string) => `public.${ident(name)}`;
const acl = (column: string, kind: string, owner: string) =>
  `ARRAY(SELECT (CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END)||':'||a.privilege_type||(CASE WHEN a.is_grantable THEN ':G' ELSE '' END)
    FROM aclexplode(COALESCE(${column},acldefault('${kind}',${owner}))) a WHERE a.grantee<>${owner} ORDER BY 1)`;

const QUERIES: Record<Exclude<keyof Snapshot, 'data'>, string> = {
  tables: `SELECT c.relname AS key,c.relkind::text AS kind,pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity AS rls,c.relforcerowsecurity AS force,
      CASE WHEN c.relkind IN ('v','m') THEN pg_get_viewdef(c.oid) END AS view,obj_description(c.oid,'pg_class') AS comment,
      EXISTS(SELECT 1 FROM pg_depend d WHERE d.objid=c.oid AND d.deptype IN ('a','i') AND d.refobjsubid>0) AS owned,
      ${acl('c.relacl', 'r', 'c.relowner')} AS acl
    FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p','S','v','m')`,
  columns: `SELECT c.relname||'.'||a.attname AS key,c.relname AS table,a.attname AS name,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS notnull,
      a.attidentity::text AS identity,a.attgenerated::text AS generated,pg_get_expr(d.adbin,d.adrelid) AS default,col_description(c.oid,a.attnum) AS comment,a.attacl::text AS acl
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum`,
  constraints: `SELECT c.relname||'.'||k.conname AS key,c.relname AS table,k.conname AS name,k.contype::text AS type,k.convalidated AS valid,pg_get_constraintdef(k.oid) AS def
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid WHERE k.connamespace='public'::regnamespace AND k.contype<>'n'
    ORDER BY CASE k.contype WHEN 'p' THEN 0 WHEN 'u' THEN 1 WHEN 'c' THEN 2 ELSE 3 END,1`,
  indexes: `SELECT i.relname AS key,t.relname AS table,pg_get_indexdef(x.indexrelid) AS def FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid
    WHERE i.relnamespace='public'::regnamespace AND NOT EXISTS(SELECT 1 FROM pg_constraint k WHERE k.conindid=x.indexrelid AND k.contype IN ('p','u','x'))`,
  functions: `SELECT p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' AS key,p.oid::regprocedure::text AS signature,p.prokind::text AS kind,pg_get_userbyid(p.proowner) AS owner,
      pg_get_functiondef(p.oid) AS def,pg_get_function_result(p.oid) AS result,p.pronargdefaults AS defaults,obj_description(p.oid,'pg_proc') AS comment,
      ${acl('p.proacl', 'f', 'p.proowner')} AS acl
    FROM pg_proc p WHERE p.pronamespace='public'::regnamespace`,
  triggers: `SELECT c.relname||'.'||t.tgname AS key,c.relname AS table,t.tgname AS name,pg_get_triggerdef(t.oid) AS def,t.tgenabled::text AS enabled
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal`,
  policies: `SELECT tablename||'.'||policyname AS key,tablename AS table,policyname AS name,permissive,roles::text[] AS roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public'`,
  types: `SELECT t.typname AS key,t.typtype::text AS kind,ARRAY(SELECT enumlabel::text FROM pg_enum e WHERE e.enumtypid=t.oid ORDER BY enumsortorder) AS labels
    FROM pg_type t WHERE t.typnamespace='public'::regnamespace AND (t.typtype IN ('e','d') OR (t.typtype='c' AND (SELECT relkind FROM pg_class WHERE oid=t.typrelid)='c'))`,
  defaultPrivileges: `SELECT defaclrole::regrole::text||':'||defaclobjtype::text AS key,ARRAY(SELECT unnest(defaclacl)::text ORDER BY 1) AS acl FROM pg_default_acl`,
  schemaGrants: `SELECT n.nspname AS key,${acl('n.nspacl', 'n', 'n.nspowner')} AS acl FROM pg_namespace n WHERE n.nspname='public'`,
};

export async function takeSnapshot(db: Db): Promise<Snapshot> {
  const snapshot = { data: {} } as Snapshot;
  for (const [group, sql] of Object.entries(QUERIES)) {
    const rows = (await db.query(sql)).rows;
    // A Windows checkout stores CRLF inside function bodies; the reviewed content is the same.
    for (const row of rows) if (typeof row.def === 'string') row.def = row.def.replace(/\r\n/g, '\n');
    // Catalog order depends on the server; columns and constraints carry their own meaningful order.
    if (group !== 'columns' && group !== 'constraints') rows.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    snapshot[group as 'tables'] = Object.fromEntries(rows.map(({ key, ...row }) => [key, row]));
  }
  // Only what a migration itself wrote: these databases hold no other rows.
  const names = Object.entries(snapshot.tables).filter(([, t]) => t.kind === 'r').map(([name]) => name);
  if (names.length) {
    const filled = (await db.query(names.map(n => `SELECT ${literal(n)} AS t WHERE EXISTS(SELECT 1 FROM ${pub(n)})`).join(' UNION ALL '))).rows;
    for (const { t } of filled) {
      const keys = primaryKey(snapshot, t);
      if (!keys) throw new Error(`ROLLBACK_SEEDED_TABLE_WITHOUT_PRIMARY_KEY:${t}`);
      const where = keys.map(k => `format('%I = %L',${literal(k)},r.${ident(k)})`).join(`||' AND '||`);
      // The moment a row was written is not part of what the migration means.
      const times = Object.values(snapshot.columns).filter(c => c.table === t && c.type.startsWith('timestamp')).map(c => literal(c.name));
      const rows = (await db.query(`SELECT ${where} AS k,(to_jsonb(r)-ARRAY[${times}]::text[])::text AS v FROM ${pub(t)} r ORDER BY 1`)).rows;
      snapshot.data[t] = Object.fromEntries(rows.map(row => [row.k, row.v]));
    }
  }
  return snapshot;
}
function primaryKey(s: Snapshot, table: string): string[] | undefined {
  const pk = Object.values(s.constraints).find(c => c.table === table && c.type === 'p');
  return pk && /\((.*)\)/.exec(pk.def)![1].split(',').map(x => x.trim().replace(/^"|"$/g, ''));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function compare(before: Record<string, Row>, after: Record<string, Row>, pick = (r: Row): unknown => r) {
  const added = Object.keys(after).filter(k => !(k in before)), removed = Object.keys(before).filter(k => !(k in after));
  return { added, removed, changed: Object.keys(before).filter(k => k in after && !same(pick(before[k]), pick(after[k]))) };
}
const columnSql = (c: Row) => {
  if (c.identity || c.generated) throw new Error(`ROLLBACK_UNSUPPORTED_COLUMN:${c.table}.${c.name}`);
  return `${ident(c.name)} ${c.type}${c.default ? ` DEFAULT ${c.default}` : ''}${c.notnull ? ' NOT NULL' : ''}`;
};
const policySql = (p: Row) => `CREATE POLICY ${ident(p.name)} ON ${pub(p.table)} AS ${p.permissive} FOR ${p.cmd} TO ${p.roles.map((r: string) => r === 'public' ? 'PUBLIC' : ident(r)).join(', ')}`
  + (p.qual ? ` USING (${p.qual})` : '') + (p.with_check ? ` WITH CHECK (${p.with_check})` : '') + ';';
const grantTarget = (kind: string) => kind === 'S' ? 'SEQUENCE' : 'TABLE';

/** Returns undefined when the migration changed nothing in the schema or its own rows. */
export function buildRollback(before: Snapshot, after: Snapshot): string | undefined {
  const guards: string[] = [], drops: string[] = [], restores: string[] = [], kept: string[] = [];
  const tables = compare(before.tables, after.tables, t => ({ kind: t.kind, view: t.view }));
  if (tables.removed.length || tables.changed.length) throw new Error(`ROLLBACK_UNSUPPORTED_TABLE_CHANGE:${[...tables.removed, ...tables.changed]}`);
  const types = compare(before.types, after.types);
  if (types.removed.length || types.changed.length) throw new Error(`ROLLBACK_UNSUPPORTED_TYPE_CHANGE:${[...types.removed, ...types.changed]}`);
  const newTables = tables.added.filter(t => after.tables[t].kind === 'r'), gone = new Set(newTables);
  const live = (row: Row) => !gone.has(row.table);

  // Guards: refuse before anything changes when real rows would be lost.
  for (const t of newTables) {
    const seeded = Object.keys(after.data[t] ?? {}).length;
    guards.push(seeded ? `(SELECT count(*) FROM ${pub(t)}) > ${seeded}` : `EXISTS (SELECT 1 FROM ${pub(t)})`);
  }
  const columns = compare(before.columns, after.columns, c => ({ type: c.type, notnull: c.notnull, default: c.default, identity: c.identity, generated: c.generated }));
  const newColumns = columns.added.map(k => after.columns[k]).filter(live);
  for (const c of newColumns) {
    if (c.generated) continue;
    const constant = c.default === null || /^('([^']|'')*'(::[a-z ]+(\[\])?)?|-?\d+(\.\d+)?|true|false)$/i.test(c.default);
    guards.push(`EXISTS (SELECT 1 FROM ${pub(c.table)}${constant ? ` WHERE ${ident(c.name)} IS DISTINCT FROM ${c.default ?? 'NULL'}` : ''})`);
  }

  const triggers = compare(before.triggers, after.triggers), policies = compare(before.policies, after.policies);
  const constraints = compare(before.constraints, after.constraints, c => c.def), indexes = compare(before.indexes, after.indexes, i => i.def);
  const touched = (d: { added: string[]; changed: string[] }, rows: Record<string, Row>) => [...d.added, ...d.changed].map(k => ({ key: k, ...rows[k] }) as Row).filter(live);
  for (const t of touched(triggers, after.triggers)) drops.push(`DROP TRIGGER ${ident(t.name)} ON ${pub(t.table)};`);
  for (const p of touched(policies, after.policies)) drops.push(`DROP POLICY ${ident(p.name)} ON ${pub(p.table)};`);
  // Foreign keys first: another key or index may be what they point at.
  const droppedConstraints = touched(constraints, after.constraints).sort((a, b) => Number(b.type === 'f') - Number(a.type === 'f'));
  const keyTables = new Set([...droppedConstraints.filter(c => c.type === 'p' || c.type === 'u'), ...touched(indexes, after.indexes).filter(i => /^CREATE UNIQUE/.test(i.def))].map(c => c.table));
  for (const c of Object.values(after.constraints)) if (gone.has(c.table) && c.type === 'f' && [...keyTables].some(t => new RegExp(`REFERENCES (public\\.)?"?${t}"?\\(`).test(c.def)))
    drops.push(`ALTER TABLE ${pub(c.table)} DROP CONSTRAINT ${ident(c.name)};`);
  for (const c of droppedConstraints) drops.push(`ALTER TABLE ${pub(c.table)} DROP CONSTRAINT ${ident(c.name)};`);
  for (const i of touched(indexes, after.indexes)) drops.push(`DROP INDEX ${pub(i.key)};`);
  for (const c of newColumns) drops.push(`ALTER TABLE ${pub(c.table)} DROP COLUMN ${ident(c.name)};`);

  const functions = compare(before.functions, after.functions, f => f.def);
  // CREATE OR REPLACE cannot change a result type or remove argument defaults.
  const recreate = functions.changed.filter(k => before.functions[k].result !== after.functions[k].result || before.functions[k].defaults < after.functions[k].defaults);
  const newFunctions = new Set(functions.added.map(k => k.split('(')[0]));
  // Constraints of new tables that call new functions would block dropping those functions.
  for (const c of Object.values(after.constraints)) if (gone.has(c.table) && c.type === 'c' && [...newFunctions].some(n => c.def.includes(`${n}(`)))
    drops.push(`ALTER TABLE ${pub(c.table)} DROP CONSTRAINT ${ident(c.name)};`);
  const tableTriggers = Object.values(after.triggers).filter(t => gone.has(t.table));
  for (const t of tableTriggers) drops.push(`DROP TRIGGER ${ident(t.name)} ON ${pub(t.table)};`);
  const dropFunctions = [...functions.added, ...recreate].map(k => `public.${k}`);
  if (dropFunctions.length) drops.push(`DROP FUNCTION\n  ${dropFunctions.join(',\n  ')};`);
  if (newTables.length) drops.push(`DROP TABLE ${newTables.map(pub).join(', ')};`);
  for (const s of tables.added.filter(t => after.tables[t].kind === 'S' && !after.tables[t].owned)) drops.push(`DROP SEQUENCE ${pub(s)};`);
  for (const v of tables.added.filter(t => 'vm'.includes(after.tables[t].kind))) drops.unshift(`DROP VIEW ${pub(v)};`);
  for (const t of types.added) drops.push(`DROP TYPE ${pub(t)};`);

  // Rows the migration added to tables that stay. A changed row is never overwritten.
  for (const [t, rows] of Object.entries(after.data)) {
    if (gone.has(t)) continue;
    const old = before.data[t] ?? {};
    if (RETAINED_DATA.has(t)) { if (!same(old, rows)) kept.push(`The client number counter keeps its value.`); continue; }
    for (const k of Object.keys(rows)) {
      if (!(k in old)) drops.push(`DELETE FROM ${pub(t)} WHERE ${k};`);
      else if (old[k] !== rows[k]) throw new Error(`ROLLBACK_UNSUPPORTED_ROW_CHANGE:${t}:${k}`);
    }
    if (Object.keys(old).some(k => !(k in rows))) throw new Error(`ROLLBACK_UNSUPPORTED_ROW_DELETE:${t}`);
  }

  for (const k of columns.removed) restores.push(`ALTER TABLE ${pub(before.columns[k].table)} ADD COLUMN ${columnSql(before.columns[k])};`);
  for (const k of columns.changed) {
    const b = before.columns[k], a = after.columns[k], alter = `ALTER TABLE ${pub(b.table)} ALTER COLUMN ${ident(b.name)}`;
    if (b.identity !== a.identity || b.generated !== a.generated) throw new Error(`ROLLBACK_UNSUPPORTED_COLUMN:${k}`);
    if (b.type !== a.type) restores.push(`${alter} TYPE ${b.type} USING ${ident(b.name)}::${b.type};`);
    if (b.default !== a.default) restores.push(b.default === null ? `${alter} DROP DEFAULT;` : `${alter} SET DEFAULT ${b.default};`);
    if (b.notnull !== a.notnull) restores.push(`${alter} ${b.notnull ? 'SET' : 'DROP'} NOT NULL;`);
  }
  for (const [k, b] of Object.entries(before.columns)) if (k in after.columns && b.comment !== after.columns[k].comment)
    restores.push(`COMMENT ON COLUMN ${pub(b.table)}.${ident(b.name)} IS ${b.comment === null ? 'NULL' : literal(b.comment)};`);

  const back = [...functions.removed, ...functions.changed];
  for (const k of back) restores.push(before.functions[k].def.trimEnd() + ';');
  for (const k of [...functions.removed, ...recreate]) restores.push(`REVOKE ALL ON FUNCTION public.${k} FROM PUBLIC, anon, authenticated;`);
  for (const k of [...constraints.removed, ...constraints.changed]) {
    const c = before.constraints[k];
    restores.push(`ALTER TABLE ${pub(c.table)} ADD CONSTRAINT ${ident(c.name)} ${c.def};`);
  }
  for (const k of [...indexes.removed, ...indexes.changed]) restores.push(`${before.indexes[k].def};`);
  for (const k of [...policies.removed, ...policies.changed]) {
    const p = before.policies[k];
    if (p.roles.some((r: string) => BROWSER.has(r) || r === 'public')) kept.push(`Policy ${p.name} on ${p.table} is not restored, because it applied to a browser role.`);
    else restores.push(policySql(p));
  }
  for (const k of [...triggers.removed, ...triggers.changed]) {
    const t = before.triggers[k];
    restores.push(`${t.def};`);
    if (t.enabled !== 'O') restores.push(`ALTER TABLE ${pub(t.table)} ${t.enabled === 'D' ? 'DISABLE' : t.enabled === 'A' ? 'ENABLE ALWAYS' : 'ENABLE REPLICA'} TRIGGER ${ident(t.name)};`);
  }

  // Privileges of server roles return to what they were; browser roles only ever lose access.
  const wasReset = new Set([...functions.removed, ...recreate]);
  let browserKept = false;
  const grants = (label: string, old: string[], now: string[]) => {
    for (const g of now.filter(x => !old.includes(x))) restores.push(`REVOKE ${g.split(':')[1]} ON ${label} FROM ${role(g)};`);
    for (const g of old.filter(x => !now.includes(x))) {
      if (BROWSER.has(g.split(':')[0])) { browserKept = true; continue; }
      restores.push(`GRANT ${g.split(':')[1]} ON ${label} TO ${role(g)}${g.endsWith(':G') ? ' WITH GRANT OPTION' : ''};`);
    }
  };
  for (const [t, b] of Object.entries(before.tables)) {
    const a = after.tables[t];
    grants(`${grantTarget(b.kind)} ${pub(t)}`, b.acl, a.acl);
    if (a.rls && !b.rls) kept.push(`Row level security stays on for ${t}.`);
    if (!a.rls && b.rls) restores.push(`ALTER TABLE ${pub(t)} ENABLE ROW LEVEL SECURITY;`);
    if (a.force && !b.force) kept.push(`Forced row level security stays on for ${t}.`);
    if (!a.force && b.force) restores.push(`ALTER TABLE ${pub(t)} FORCE ROW LEVEL SECURITY;`);
    if (a.owner !== b.owner) throw new Error(`ROLLBACK_UNSUPPORTED_OWNER_CHANGE:${t}`);
    if (a.comment !== b.comment) restores.push(`COMMENT ON TABLE ${pub(t)} IS ${b.comment === null ? 'NULL' : literal(b.comment)};`);
  }
  for (const [k, b] of Object.entries(before.functions)) grants(`FUNCTION public.${k}`, b.acl, wasReset.has(k) ? [] : after.functions[k].acl);
  grants('SCHEMA public', before.schemaGrants.public.acl, after.schemaGrants.public.acl);
  if (browserKept) kept.push('Access removed from PUBLIC, anon or authenticated stays removed.');
  if (!same(before.defaultPrivileges, after.defaultPrivileges)) kept.push('Tightened default privileges for new objects stay in place.');

  if (!drops.length && !restores.length && !kept.length) return undefined;
  const parts: string[] = [];
  if (kept.length) parts.push(`-- Kept on purpose:\n${[...new Set(kept)].map(k => `--   ${k}`).join('\n')}`);
  parts.push(`BEGIN;\nSET LOCAL lock_timeout = '10s';\nSET LOCAL check_function_bodies = off;\nSET LOCAL search_path = pg_catalog, public;`);
  if (guards.length) parts.push(`-- Refuse to delete real rows. Export them or restore the backup instead.\nDO $rollback_guard$\nBEGIN\n${guards.map(g =>
    `  IF ${g} THEN\n    RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT' USING DETAIL = ${literal(/public\."?([a-z0-9_]+)/.exec(g)![1])};\n  END IF;`).join('\n')}\nEND $rollback_guard$;`);
  if (drops.length) parts.push(`-- Remove what the migration added.\n${drops.join('\n')}`);
  if (restores.length) parts.push(`-- Restore what it replaced.\n${restores.join('\n')}`);
  parts.push('COMMIT;');
  return parts.join('\n\n') + '\n';
}
const role = (grant: string) => { const r = grant.split(':')[0]; return r === 'PUBLIC' ? r : ident(r); };

/** PostgreSQL prints `varchar IN (...)` in one form when written and in another once that text is loaded again. */
export const settledCheck = (def: string) => def.replace(/\(ARRAY\[((?:'(?:[^']|'')*'::character varying(?:, )?)+)\]\)::text\[\]/g,
  (_, items: string) => `ARRAY[${items.replace(/'(?:[^']|'')*'::character varying/g, item => `(${item})::text`)}]`);

/** Every way `actual` differs from `expected`, apart from the deliberate differences described above. */
export function rollbackDifferences(expected: Snapshot, actual: Snapshot): string[] {
  const out: string[] = [];
  const wider = (label: string, old: string[], now: string[]) => {
    const server = (list: string[]) => list.filter(g => !BROWSER.has(g.split(':')[0]));
    if (!same(server(old), server(now))) out.push(`${label}: server privileges`);
    if (now.some(g => BROWSER.has(g.split(':')[0]) && !old.includes(g))) out.push(`${label}: browser role gained access`);
  };
  for (const group of ['tables', 'columns', 'constraints', 'indexes', 'functions', 'triggers', 'policies', 'types'] as const) {
    const plain = (r: Row) => { const { acl: _acl, rls: _rls, force: _force, ...rest } = r; return group === 'columns' ? { ...rest, acl: _acl } : group === 'constraints' ? { ...rest, def: settledCheck(rest.def) } : rest; };
    const d = compare(expected[group], actual[group], plain);
    for (const k of d.added) out.push(`${group}: ${k} still there`);
    for (const k of d.removed) {
      if (group === 'policies' && expected.policies[k].roles.some((r: string) => BROWSER.has(r) || r === 'public')) continue;
      out.push(`${group}: ${k} missing`);
    }
    for (const k of d.changed) out.push(`${group}: ${k} different`);
  }
  for (const [t, e] of Object.entries(expected.tables)) {
    const a = actual.tables[t]; if (!a) continue;
    wider(t, e.acl, a.acl);
    if ((e.rls && !a.rls) || (e.force && !a.force)) out.push(`${t}: row level security weakened`);
  }
  for (const [k, e] of Object.entries(expected.functions)) if (actual.functions[k]) wider(k, e.acl, actual.functions[k].acl);
  wider('schema public', expected.schemaGrants.public.acl, actual.schemaGrants.public.acl);
  for (const t of new Set([...Object.keys(expected.data), ...Object.keys(actual.data)]))
    if (!RETAINED_DATA.has(t) && !same(expected.data[t] ?? {}, actual.data[t] ?? {})) out.push(`data: ${t}`);
  return out;
}
