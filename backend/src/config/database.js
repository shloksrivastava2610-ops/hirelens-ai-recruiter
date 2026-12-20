import mongoose from 'mongoose';

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let listenersAttached = false;

function attachLifecycleListeners(logger) {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connection established', { state: 'connected' });
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB connection lost', { state: 'disconnected' });
  });

  mongoose.connection.on('error', (err) => {
    logger.error('MongoDB connection error', { error: err });
  });
}

export function getDatabaseStatus() {
  return READY_STATE_LABELS[mongoose.connection.readyState] ?? 'disconnected';
}

export async function connectDatabase(mongoUri, logger) {
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to connect to MongoDB');
  }

  attachLifecycleListeners(logger);

  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 5000,
    });
    return mongoose.connection;
  } catch (err) {
    logger.error('Failed to connect to MongoDB', { error: err });
    throw err;
  }
}

export async function disconnectDatabase(logger) {
  if (mongoose.connection.readyState === 0) return;
  await mongoose.disconnect();
  logger?.info('MongoDB connection closed gracefully');
}
