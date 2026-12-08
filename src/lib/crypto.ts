import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;

let ephemeralEncryptionKey: Buffer | null = null;
let ephemeralSessionSecret: Buffer | null = null;

function parseKeyMaterial(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === KEY_BYTES) {
    return b64;
  }

  // Derive a 32-byte key deterministically if a passphrase-style secret was configured
  return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
}

export function getEncryptionKey(): Buffer {
  const envKey = process.env.ENCRYPTION_KEY;
  if (envKey) {
    const parsed = parseKeyMaterial(envKey);
    if (parsed && parsed.length === KEY_BYTES) {
      return parsed;
    }
  }
  if (!ephemeralEncryptionKey) {
    ephemeralEncryptionKey = crypto.randomBytes(KEY_BYTES);
  }
  return ephemeralEncryptionKey;
}

export function encryptField(plaintext: string, keyOverride?: Buffer): string {
  const key = keyOverride ?? getEncryptionKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptField(ciphertext: string, keyOverride?: Buffer): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted field format');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = keyOverride ?? getEncryptionKey();
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString('utf8');
}

export function computeBlindIndex(
  businessId: string,
  value: string,
  keyOverride?: Buffer
): string {
  const key = keyOverride ?? getEncryptionKey();
  const normalized = value.trim().toLowerCase().replace(/\s+/g, '');
  return crypto
    .createHmac('sha256', key)
    .update(`${businessId}:${normalized}`, 'utf8')
    .digest('hex');
}

function getSessionSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return crypto.createHash('sha256').update(envSecret.trim(), 'utf8').digest();
  }
  if (!ephemeralSessionSecret) {
    ephemeralSessionSecret = crypto.randomBytes(KEY_BYTES);
  }
  return ephemeralSessionSecret;
}

export interface DemoSessionPayload {
  sub: string; // authUid
  businessId: string;
  role: 'OWNER' | 'STAFF';
  exp: number; // unix epoch seconds
  kind: 'demo';
}

export function signDemoSessionToken(payload: Omit<DemoSessionPayload, 'exp' | 'kind'>, ttlSeconds = 7200): string {
  const fullPayload: DemoSessionPayload = {
    ...payload,
    kind: 'demo',
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded, 'utf8')
    .digest('base64url');
  return `demo.${encoded}.${sig}`;
}

export function verifyDemoSessionToken(token: string): DemoSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'demo') {
    return null;
  }
  const [, encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded, 'utf8')
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as DemoSessionPayload;
    if (
      parsed.kind !== 'demo' ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.businessId !== 'string' ||
      (parsed.role !== 'OWNER' && parsed.role !== 'STAFF') ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
