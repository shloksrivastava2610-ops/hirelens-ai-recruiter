const LEVEL_PRIORITY = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACTED_KEY_PATTERN =
  /password|secret|token|apikey|api_key|authorization|cookie|set-cookie|setcookie|csrf|jwt|mongodburi|mongodb_uri|extractedtext|rawresume/i;

function sanitizeMeta(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      code: value.code,
    };
  }
  if (typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMeta(item, seen));
  }

  const sanitized = {};
  for (const [key, entry] of Object.entries(value)) {
    sanitized[key] = REDACTED_KEY_PATTERN.test(key) ? '[REDACTED]' : sanitizeMeta(entry, seen);
  }
  return sanitized;
}

export function createLogger({ level = 'info', service = 'hirelens-backend' } = {}) {
  const minPriority = LEVEL_PRIORITY[level] ?? LEVEL_PRIORITY.info;

  const write = (entryLevel, message, meta) => {
    if ((LEVEL_PRIORITY[entryLevel] ?? LEVEL_PRIORITY.info) < minPriority) {
      return;
    }

    const payload = {
      timestamp: new Date().toISOString(),
      level: entryLevel,
      service,
      message,
      ...(meta && Object.keys(meta).length > 0 ? { meta: sanitizeMeta(meta) } : {}),
    };

    const line = JSON.stringify(payload);
    if (entryLevel === 'error' || entryLevel === 'warn') {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  };

  return {
    debug: (message, meta) => write('debug', message, meta),
    info: (message, meta) => write('info', message, meta),
    warn: (message, meta) => write('warn', message, meta),
    error: (message, meta) => write('error', message, meta),
  };
}
