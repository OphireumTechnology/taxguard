import { describe, expect, it } from 'vitest';
import { postgresPoolConfig } from '../server/taxguard/postgresPool';

const DATABASE_URL = 'postgresql://synthetic:synthetic@localhost:5432/taxguard_test';

describe('durable PostgreSQL pool configuration', () => {
  it('requires verified TLS and bounded connections', () => {
    const config = postgresPoolConfig({ DATABASE_URL });
    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    expect(config.max).toBe(5);
    expect(config.connectionTimeoutMillis).toBe(5000);
  });
  it('accepts explicit bounded configuration and CA', () => {
    const config = postgresPoolConfig({ DATABASE_URL, DB_POOL_MAX: '10', DB_CONNECTION_TIMEOUT_MS: '8000', DB_CA_CERT: 'synthetic-ca' });
    expect(config.max).toBe(10);
    expect(config.connectionTimeoutMillis).toBe(8000);
    expect(config.ssl).toEqual({ rejectUnauthorized: true, ca: 'synthetic-ca' });
  });
  it.each([undefined, 'invalid', 'http://localhost/db', DATABASE_URL + '?sslmode=disable'])('rejects invalid connection URL %s', value => {
    expect(() => postgresPoolConfig({ DATABASE_URL: value })).toThrow();
  });
  it.each(['0', '31', 'NaN', '1.5', '-1'])('rejects invalid pool size %s', value => {
    expect(() => postgresPoolConfig({ DATABASE_URL, DB_POOL_MAX: value })).toThrow();
  });
});
