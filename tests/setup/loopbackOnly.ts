import { Socket } from 'node:net';

function installLoopbackGuard() {
  const installed = Symbol.for('taxguard.vitest.loopbackGuard');
  const connect = Socket.prototype.connect;
  if (Reflect.get(connect, installed)) return;

  // node:net passes a normalized [options, callback] tuple to Socket.connect.
  Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
    const [target, hostArgument] = Array.isArray(args[0]) ? args[0] : args;
    const host = typeof target === 'object' && target !== null && 'host' in target
      && !('path' in target && typeof target.path === 'string')
      ? target.host
      : typeof target === 'number' ? hostArgument : undefined;

    if (host !== '127.0.0.1' && host !== '::1') {
      throw new Error('Vitest blocked a connection without a numeric loopback address. Stub the transport in this test.');
    }

    return Reflect.apply(connect, this, args);
  };
  Reflect.set(Socket.prototype.connect, installed, true);
}

// Guard the connection itself so HTTP redirects and SDK clients use the same policy as fetch.
installLoopbackGuard();
