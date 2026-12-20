import bcrypt from 'bcryptjs';
import { validateEnv } from '../backend/src/config/env.js';
import { createLogger } from '../backend/src/config/logger.js';
import { connectDatabase, disconnectDatabase } from '../backend/src/config/database.js';
import { User } from '../backend/src/models/user-model.js';
import { recordAuditEvent } from '../backend/src/services/audit-service.js';

const BCRYPT_COST = 12;

async function seedRecruiter() {
  const env = validateEnv(process.env, { requireDatabase: true });
  const logger = createLogger({ level: env.LOG_LEVEL, service: 'hirelens-seed' });

  const name = env.SEED_RECRUITER_NAME || 'HireLens Recruiter';
  const email = env.SEED_RECRUITER_EMAIL.toLowerCase();
  const password = env.SEED_RECRUITER_PASSWORD;

  if (!email || !password) {
    logger.error(
      'Missing SEED_RECRUITER_EMAIL or SEED_RECRUITER_PASSWORD in backend/.env. Aborting seed.'
    );
    process.exit(1);
  }

  if (password.length < 10) {
    logger.error('SEED_RECRUITER_PASSWORD must be at least 10 characters long.');
    process.exit(1);
  }

  await connectDatabase(env.MONGODB_URI, logger);

  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

    const existing = await User.findOne({ email });
    if (existing) {
      existing.name = name;
      existing.passwordHash = passwordHash;
      existing.role = 'recruiter';
      existing.isActive = true;
      await existing.save();

      await recordAuditEvent(
        {
          userId: existing._id,
          action: 'seed.recruiter_updated',
          resourceType: 'User',
          resourceId: existing._id,
          metadata: { role: existing.role },
        },
        logger
      );

      logger.info('Seeded recruiter account updated', { email, userId: String(existing._id) });
    } else {
      const created = await User.create({
        name,
        email,
        passwordHash,
        role: 'recruiter',
        isActive: true,
      });

      await recordAuditEvent(
        {
          userId: created._id,
          action: 'seed.recruiter_created',
          resourceType: 'User',
          resourceId: created._id,
          metadata: { role: created.role },
        },
        logger
      );

      logger.info('Seeded recruiter account created', { email, userId: String(created._id) });
    }
  } finally {
    await disconnectDatabase(logger);
  }
}

seedRecruiter().catch((err) => {
  process.stderr.write(`${JSON.stringify({ level: 'error', message: err.message })}\n`);
  process.exit(1);
});
