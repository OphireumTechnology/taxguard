/**
 * When the server says that the session of a request is over, the whole website ends it: the client's data leaves the
 * screen and the sign-in page opens. It is done here, once, for every request: each part of the website has its own
 * small client, and most of them only showed an error and left the data of the ended session on the screen.
 *
 * Only these answers mean it. A refused password, a missing permission or a server that is not available does not.
 */
const ENDED: Record<number, readonly string[]> = {
  401: ['AUTH_REQUIRED', 'SESSION_INVALID', 'SESSION_EXPIRED', 'SESSION_REVOKED', 'SESSION_NOT_FOUND', 'SESSION_IDLE_EXPIRED', 'SESSION_ABSOLUTE_EXPIRED', 'USER_NOT_FOUND', 'WORKFORCE_SESSION_REVOKED'],
  403: ['STAFF_MFA_REQUIRED', 'ACCOUNT_DISABLED', 'IDENTITY_DISABLED'],
};
export interface SessionHolder { current(): string | null; end(): void }

export function withSessionEnd(send: typeof fetch, session: SessionHolder): typeof fetch {
  return async (input, init) => {
    const response = await send(input, init), codes = ENDED[response.status];
    if (!codes || typeof response.clone !== 'function') return response;
    const request = typeof input === 'object' && 'url' in input ? input : undefined;
    const token = /^Bearer (.+)$/.exec(new Headers(init?.headers ?? request?.headers).get('authorization') ?? '')?.[1];
    if (!token || !(request?.url ?? String(input)).split(/[?#]/)[0].includes('/api/')) return response;
    const answer = await response.clone().json().catch(() => null) as { code?: unknown } | null;
    // The caller handles its own answer first. A newer session, begun in the meantime, is left alone.
    if (codes.includes(String(answer?.code))) setTimeout(() => { if (session.current() === token) session.end(); });
    return response;
  };
}
