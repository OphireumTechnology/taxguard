import { createHash } from 'node:crypto';
import { circuitFor } from '../../integrations/circuitBreaker';

type Receipt = {
  messageId?: string; senderKind?: string; own?: boolean; visibility?: string; replayed?: boolean;
};
const address = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

// Use only the persisted RPC result. No message content, subject or recipient from the HTTP body.
export async function withStaffNotice<T>(
  saved: Promise<T>, tenant: string, client: string, reply: boolean,
  env: NodeJS.ProcessEnv = process.env, transport: typeof fetch = fetch
): Promise<T> {
  const result = await saved;
  if (env.DESTRIA_STAFF_MAIL !== 'enabled' || !tenant || !client) return result;
  const receipt = (reply ? result : (result as { message?: Receipt } | null)?.message) as Receipt | undefined;
  if (receipt?.senderKind !== 'staff' || receipt.own !== true || receipt.visibility !== 'CLIENT_VISIBLE'
      || receipt.replayed !== false || !receipt.messageId) return result;
  try {
    const directory = JSON.parse(env.DESTRIA_VERIFIED_CONTACTS || '{}');
    const to = directory?.[tenant]?.[client];
    const from = env.DESTRIA_MAIL_FROM || '';
    if (typeof to !== 'string' || !address.test(to) || !address.test(from)
        || !from.toLowerCase().endsWith('@destriataxservices.com') || !env.RESEND_API_KEY) {
      throw new Error('Mail configuration unavailable');
    }
    const key = createHash('sha256').update(JSON.stringify([tenant, client, receipt.messageId])).digest('hex');
    await circuitFor('STAFF_MAIL', transport).run(async () => {
    const response = await transport('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json',
        'Idempotency-Key': 'portal-' + key },
      body: JSON.stringify({
        from: 'Destria Tax Services, LLC <' + from + '>', to: [to], reply_to: from,
        subject: reply ? 'Destria replied in your Client Portal' : 'New message from Destria Tax Services',
        template: {
          id: reply ? '6a5fc685-7687-4729-829f-544320b6775a' : 'f773e27e-0232-4303-80d8-ff79242af6b2',
          variables: {
            SENDER_NAME: 'The Destria Tax Services Team',
            MESSAGE_BODY: reply
              ? 'Our team replied to your message. Sign in to the Client Portal to read the reply and continue the conversation.'
              : 'Our team sent you a secure message. Sign in to your Client Portal to read it and respond.'
          }
        }
      })
    });
    if (!response.ok) throw Object.assign(new Error('Delivery rejected'), { ours: response.status >= 400 && response.status < 500 && response.status !== 429 });
    }, error => !(error as { ours?: boolean }).ours);
  } catch {
    // The portal write already committed. Never prompt a duplicate post or log client data.
    console.warn('DESTRIA_STAFF_NOTICE_FAILED');
  }
  return result;
}
