/**
 * Gives up on a call to the database service that does not answer. Without a limit one hanging service would hold every
 * request, and the memory it uses, until the platform cuts it. The caller answers as for any unreachable service; a
 * write may still have been done, so it is repeated only with its idempotency key, never here. Files take longer.
 */
export const DATABASE_CALL_MS = 20_000, FILE_CALL_MS = 120_000;

export function withTimeLimit(send: typeof fetch = (input, init) => fetch(input, init), callMs = DATABASE_CALL_MS, fileMs = FILE_CALL_MS): typeof fetch {
  return (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    const limit = AbortSignal.timeout(path.startsWith('/storage/') ? fileMs : callMs);
    return send(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
  };
}
