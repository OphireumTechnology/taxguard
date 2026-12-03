import { Socket } from 'node:net';
import { createServer } from 'node:http';
import { expect, it } from 'vitest';

it('rejects TCP connections to external hosts before connecting', () => {
  const socket = new Socket();
  expect(() => socket.connect({ host: '192.0.2.1', port: 443 })).toThrow('Vitest blocked');
  expect(socket.connecting).toBe(false);
});

it('blocks fetch to external hosts through the same connection guard', async () => {
  await expect(fetch('http://192.0.2.1/')).rejects.toMatchObject({
    cause: { message: expect.stringContaining('Vitest blocked') },
  });
});

it('allows a local HTTP fixture and blocks its outbound redirect', async () => {
  const server = createServer((request, response) => {
    if (request.url === '/redirect') response.writeHead(302, { location: 'http://192.0.2.1/' });
    response.end('fixture');
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing loopback fixture address');
    const origin = `http://127.0.0.1:${address.port}`;
    expect(await (await fetch(origin)).text()).toBe('fixture');
    await expect(fetch(`${origin}/redirect`)).rejects.toMatchObject({
      cause: { message: expect.stringContaining('Vitest blocked') },
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
