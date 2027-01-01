export function clientDraft(p: Readonly<Record<string, unknown>>, year: number) {
  function label(value: unknown) {
    if (typeof value !== 'string' || value.length > 120 ||
        /[\p{Default_Ignorable_Code_Point}\p{Cs}]/u.test(value))
      throw new Error('COMMUNICATION_INVALID_INPUT');
    const normalized = value.normalize('NFKC');
    if (!normalized.trim() || normalized.length > 120 ||
        /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>@]|https?:|www\./iu.test(normalized))
      throw new Error('COMMUNICATION_INVALID_INPUT');
    return value.trim().replace(/ +/g, ' ');
  }
  if (!Number.isInteger(year) || year < 1900 || year > 9999 ||
      (p.recipient_role !== undefined && p.recipient_role !== 'client'))
    throw new Error('COMMUNICATION_INVALID_INPUT');
  const topic = label(p.topic);
  const raw = p.requested_items === undefined ? [] : p.requested_items;
  if (!Array.isArray(raw) || raw.length > 25) throw new Error('COMMUNICATION_INVALID_INPUT');
  const unique = new Map<string, string>();
  for (const entry of raw) {
    const item = label(entry);
    const key = item.normalize('NFKC').toLowerCase().replace(/ +/g, ' ');
    if (!unique.has(key)) unique.set(key, item);
  }
  const items = [...unique.values()];
  const template = items.length ? 'DOCUMENT_REMINDER' : 'CASE_UPDATE';
  const checklist = ['Confirm the client and engagement year', 'Verify the portal recipient and access',
    'Check the template and case status', 'Obtain staff approval before sending'];
  if (items.length) checklist.splice(2, 0, 'Confirm each document is still outstanding');
  const draftBody = [
    'Subject: TaxGuard Case Update (' + year + ') — ' + topic,
    '', 'Hello,',
    items.length
      ? 'Please upload the following items for your ' + year + ' engagement through the secure Client Portal:\n' +
        items.map(item => '- ' + item).join('\n')
      : 'Please review the update about ' + topic + ' for your ' + year + ' engagement in the secure Client Portal.',
    'Please do not send sensitive tax documents by regular email.',
  ].join('\n');
  return { topic, draftBody, items, template, checklist };
}
