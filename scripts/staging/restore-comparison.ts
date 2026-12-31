// PostgreSQL 17 can reparse a cast on a varchar literal array as casts on its
// elements. Match only the two deparser forms, retaining order, types and values.
export function restoreExpression(sql: string) {
  return sql
    .replace(/ARRAY\[('[A-Za-z0-9_ -]+'::character varying(?:, '[A-Za-z0-9_ -]+'::character varying)*)\]::text\[\]/g,
      (_, values: string) => 'ARRAY[' + values.split(', ').map(value => value + '::text').join(', ') + ']')
    .replace(/\(ARRAY\[('[A-Za-z0-9_ -]+'::character varying(?:, '[A-Za-z0-9_ -]+'::character varying)*)\]\)::text\[\]/g,
      (_, values: string) => 'ARRAY[' + values.split(', ').map(value => '(' + value + ')::text').join(', ') + ']');
}

// Keep the general drift fingerprint strict. Only the dump/restore comparison
// expands implicit owner grants using the server's own defaults.
export function restoreCatalog(groups: Record<string, unknown>, defaults: Map<string, string[]>) {
  const copy = structuredClone(groups);
  for (const table of copy.tables as { relname: string; acl_default: boolean; acl: string[] }[]) {
    if (!table.acl_default) continue;
    const acl = defaults.get(table.relname);
    if (!acl) throw new Error('BACKUP_ACL_DEFAULT_MISSING');
    table.acl = acl;
    table.acl_default = false;
  }
  for (const [group, fields] of Object.entries({ constraints: ['definition'], indexes: ['indexdef'], policies: ['qual', 'with_check'] })) {
    for (const row of copy[group] as Record<string, string>[]) {
      for (const field of fields) if (row[field]) row[field] = restoreExpression(row[field]);
    }
  }
  return copy;
}
