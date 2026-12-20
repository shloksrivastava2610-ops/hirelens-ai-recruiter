import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User } from '../../models/user-model.js';
import { recordAuditEvent } from '../audit-service.js';
import { unauthorized } from '../../utils/app-error.js';

// Precomputed dummy hash to keep timing consistent when email is unknown.
const DUMMY_PASSWORD_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6N3D2gX3h2M0H1h0H1h0H1h0H1h0H1a';

export async function loginRecruiter({ email, password }, { env, logger }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  const passwordHash = user?.passwordHash || DUMMY_PASSWORD_HASH;
  const passwordValid = await bcrypt.compare(password, passwordHash);

  if (!user || !user.isActive || !passwordValid) {
    await recordAuditEvent(
      {
        userId: user?._id ?? null,
        action: 'auth.login_failed',
        resourceType: 'User',
        resourceId: user?._id ?? null,
        metadata: { reason: 'invalid_credentials' },
      },
      logger
    );
    throw unauthorized('Invalid email or password');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const token = jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
    },
    env.AUTH_JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: env.AUTH_TOKEN_EXPIRES_IN,
    }
  );

  await recordAuditEvent(
    {
      userId: user._id,
      action: 'auth.login',
      resourceType: 'User',
      resourceId: user._id,
      metadata: { role: user.role },
    },
    logger
  );

  return {
    token,
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      lastLoginAt: user.lastLoginAt,
    },
  };
}

export async function logoutRecruiter({ userId, logger }) {
  await recordAuditEvent(
    {
      userId: userId ?? null,
      action: 'auth.logout',
      resourceType: 'User',
      resourceId: userId ?? null,
      metadata: {},
    },
    logger
  );
}
