/**
 * Two identical requests at the same moment can both find nothing and both insert. PostgreSQL then lets one through and
 * refuses the other with a duplicate key (SQLSTATE 23505), and that whole call is undone. Made once more, the call finds
 * the first one's row and answers as for any repeat, or with its own named refusal. So a database function call that
 * ends in 23505 is sent exactly once more; every other answer, and every other kind of request, is passed on as it is.
 */
export function repeatDuplicateKeyOnce(send: typeof fetch = (input, init) => fetch(input, init)): typeof fetch {
  return async (input, init) => {
    const first = await send(input, init);
    if (first.status !== 409 || init?.method !== 'POST' || (init.body != null && typeof init.body !== 'string') || init.signal?.aborted
      || !/\/rest\/v1\/rpc\/[a-z0-9_]+$/.test(new URL(input instanceof Request ? input.url : String(input)).pathname)) return first;
    const code = await first.clone().json().then((body: { code?: unknown }) => body?.code, () => undefined);
    return code === '23505' ? send(input, init) : first;
  };
}
