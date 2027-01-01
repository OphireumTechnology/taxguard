/**
 * The key of a request that may be sent again. The same content keeps its key until the server confirms it or clearly
 * refuses it (4xx), so that a second click after a lost answer or a server failure is the same request, stored once.
 */
export function repeatedRequestKey() {
  let pending: { content: string; key: string } | null = null;
  return {
    keyFor(content: unknown): string {
      const text = JSON.stringify(content);
      if (pending?.content !== text) pending = { content: text, key: crypto.randomUUID() };
      return pending.key;
    },
    confirmed() { pending = null; },
    failed(error: unknown) {
      const status = Number((error as { status?: unknown } | null)?.status);
      if (status >= 400 && status < 500) pending = null;
    },
  };
}
