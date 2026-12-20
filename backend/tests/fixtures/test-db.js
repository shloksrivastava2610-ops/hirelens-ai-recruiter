import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongoServer;

/**
 * Start an isolated in-memory MongoDB instance for tests.
 * Explicitly guarantees tests never connect to Atlas or any development database.
 */
export async function startTestDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();

  if (uri.startsWith('mongodb+srv://') || (!uri.includes('127.0.0.1') && !uri.includes('localhost'))) {
    throw new Error('Test database safety guard triggered: refusing non-local MongoDB URI');
  }

  await mongoose.connect(uri, { dbName: 'hirelens_test' });
  return { uri, dbName: mongoose.connection.name };
}

export async function clearTestDatabase() {
  if (mongoose.connection.readyState !== 1) return;
  const dbName = mongoose.connection.name;
  if (!dbName.toLowerCase().includes('test')) {
    throw new Error(`Refusing to clear non-test database: "${dbName}"`);
  }
  const collections = mongoose.connection.collections;
  await Promise.all(Object.values(collections).map((col) => col.deleteMany({})));
}

export async function stopTestDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}

export function extractCookieValue(setCookieHeaders, cookieName) {
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [];
  const prefix = `${cookieName}=`;
  for (const header of list) {
    const firstPart = header.split(';')[0];
    if (firstPart.startsWith(prefix)) {
      return firstPart.slice(prefix.length);
    }
  }
  return null;
}

export function createSilentLogger() {
  return {
    debug() {},
    info() {},
    warn() {},
    error() {},
  };
}

export const TEST_JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long!!';
