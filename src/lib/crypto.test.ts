import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  computeBlindIndex,
  decryptField,
  encryptField,
  signDemoSessionToken,
  verifyDemoSessionToken,
} from './crypto';

test('AES-256-GCM encrypts and decrypts personal data with unique random IVs', () => {
  const key = crypto.randomBytes(32);
  const plaintext = 'Fake Patient Priya Sharma (+91 90000 12345)';

  const c1 = encryptField(plaintext, key);
  const c2 = encryptField(plaintext, key);

  assert.notEqual(c1, plaintext);
  assert.notEqual(c1, c2, 'Identical plaintexts must produce distinct ciphertexts');
  assert.equal(decryptField(c1, key), plaintext);
  assert.equal(decryptField(c2, key), plaintext);
});

test('AES-256-GCM rejects tampered ciphertext or wrong key', () => {
  const key = crypto.randomBytes(32);
  const wrongKey = crypto.randomBytes(32);
  const encrypted = encryptField('sensitive-demo-contact@example.invalid', key);

  const parts = encrypted.split(':');
  parts[3] = Buffer.from('tampered-payload').toString('base64');
  const tampered = parts.join(':');

  assert.throws(() => decryptField(tampered, key));
  assert.throws(() => decryptField(encrypted, wrongKey));
});

test('Blind index is deterministic within a business and isolated across businesses', () => {
  const key = crypto.randomBytes(32);
  const idxClinicA1 = computeBlindIndex('biz-a', ' +91 90000 11111 ', key);
  const idxClinicA2 = computeBlindIndex('biz-a', '+919000011111', key);
  const idxClinicB = computeBlindIndex('biz-b', '+919000011111', key);

  assert.equal(idxClinicA1, idxClinicA2);
  assert.notEqual(idxClinicA1, idxClinicB);
});

test('Demo session tokens verify validly and reject tampering or expiry', () => {
  const token = signDemoSessionToken(
    { sub: 'demo:arogya-owner', businessId: '11111111-1111-1111-1111-111111111111', role: 'OWNER' },
    300
  );
  const verified = verifyDemoSessionToken(token);
  assert.ok(verified);
  assert.equal(verified.sub, 'demo:arogya-owner');
  assert.equal(verified.role, 'OWNER');

  // Tamper signature
  assert.equal(verifyDemoSessionToken(`${token}x`), null);

  // Expired token
  const expired = signDemoSessionToken(
    { sub: 'demo:arogya-owner', businessId: '11111111-1111-1111-1111-111111111111', role: 'OWNER' },
    -10
  );
  assert.equal(verifyDemoSessionToken(expired), null);
});
