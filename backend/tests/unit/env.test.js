import { describe, expect, it } from 'vitest';
import { validateEnv } from '../../src/config/env.js';

describe('validateEnv', () => {
  it('applies safe defaults when optional vars are omitted', () => {
    const env = validateEnv({ NODE_ENV: 'test' });

    expect(env.PORT).toBe(5000);
    expect(env.CLIENT_URL).toBe('http://localhost:5173');
    expect(env.allowedOrigins).toEqual(['http://localhost:5173']);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.isTest).toBe(true);
  });

  it('supports comma-separated CLIENT_URL origins', () => {
    const env = validateEnv({
      NODE_ENV: 'development',
      CLIENT_URL: 'http://localhost:5173, https://app.example.com',
    });

    expect(env.allowedOrigins).toEqual(['http://localhost:5173', 'https://app.example.com']);
  });

  it('throws when requireDatabase is true and MONGODB_URI is missing', () => {
    expect(() => validateEnv({ NODE_ENV: 'development' }, { requireDatabase: true })).toThrow(
      /MONGODB_URI/
    );
  });

  it('throws on invalid PORT', () => {
    expect(() => validateEnv({ PORT: 'not-a-number' })).toThrow(/PORT/);
  });

  it('throws on invalid CLIENT_URL scheme', () => {
    expect(() => validateEnv({ CLIENT_URL: 'ftp://example.com' })).toThrow(/CLIENT_URL/);
  });

  it('throws on invalid MONGODB_URI protocol without echoing secrets', () => {
    expect(() =>
      validateEnv({ MONGODB_URI: 'http://secret-password@host/db' })
    ).toThrow(/mongodb:\/\//);
    expect(() =>
      validateEnv({ MONGODB_URI: 'http://secret-password@host/db' })
    ).not.toThrow(/secret-password/);
  });

  it('requires AUTH_JWT_SECRET >= 32 characters when requireAuth is true', () => {
    expect(() => validateEnv({ NODE_ENV: 'development' }, { requireAuth: true })).toThrow(
      /AUTH_JWT_SECRET/
    );
    expect(() => validateEnv({ AUTH_JWT_SECRET: 'too-short-secret' })).toThrow(/AUTH_JWT_SECRET/);
    const ok = validateEnv({
      NODE_ENV: 'production',
      AUTH_JWT_SECRET: 'a-very-long-production-secret-key-over-32-chars!!',
    });
    expect(ok.cookieSecure).toBe(true);
  });
});
