const SENSITIVE_KEY_PATTERNS = [
  /email/i,
  /phone/i,
  /mobile/i,
  /name/i,
  /patient/i,
  /guardian/i,
  /contact/i,
  /address/i,
  /dob/i,
  /birth/i,
  /aadhaar/i,
  /aadhar/i,
  /pan/i,
  /password/i,
  /secret/i,
  /token/i,
  /authorization/i,
  /cookie/i,
  /details/i,
  /diagnosis/i,
  /prescription/i,
];

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_REGEX = /(?:\+?\d[\d\s-]{8,14}\d)/g;

export function scrubPiiString(input: string): string {
  return input
    .replace(EMAIL_REGEX, '[REDACTED_EMAIL]')
    .replace(PHONE_REGEX, '[REDACTED_PHONE]');
}

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

export function sanitizeLogPayload(value: unknown, depth = 0): unknown {
  if (depth > 6) {
    return '[TRUNCATED]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return scrubPiiString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogPayload(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeLogPayload(v, depth + 1);
      }
    }
    return out;
  }
  return '[UNSERIALIZABLE]';
}

export type LogLevel = 'info' | 'warn' | 'error';

export function formatSafeLogEntry(
  level: LogLevel,
  event: string,
  meta?: Record<string, unknown>
): string {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event: scrubPiiString(event),
    meta: meta ? sanitizeLogPayload(meta) : {},
  };
  return JSON.stringify(entry);
}

export const appLogger = {
  info(event: string, meta?: Record<string, unknown>): void {
    console.log(formatSafeLogEntry('info', event, meta));
  },
  warn(event: string, meta?: Record<string, unknown>): void {
    console.warn(formatSafeLogEntry('warn', event, meta));
  },
  error(event: string, meta?: Record<string, unknown>): void {
    console.error(formatSafeLogEntry('error', event, meta));
  },
};
