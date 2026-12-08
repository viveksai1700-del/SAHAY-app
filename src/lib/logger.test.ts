import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSafeLogEntry, sanitizeLogPayload, scrubPiiString } from './logger';

test('sanitizeLogPayload redacts personal data keys at all nesting depths', () => {
  const raw = {
    businessId: 'biz-123',
    action: 'CONSENT_RECORDED',
    email: 'patient.demo@example.invalid',
    phone: '+91 90000 54321',
    patientName: 'Aarav Fake',
    nested: {
      guardianContact: '+91 90000 99999',
      authorization: 'Bearer secret-token',
      safeCount: 3,
    },
  };

  const sanitized = sanitizeLogPayload(raw) as Record<string, unknown>;
  assert.equal(sanitized.businessId, 'biz-123');
  assert.equal(sanitized.action, 'CONSENT_RECORDED');
  assert.equal(sanitized.email, '[REDACTED]');
  assert.equal(sanitized.phone, '[REDACTED]');
  assert.equal(sanitized.patientName, '[REDACTED]');

  const nested = sanitized.nested as Record<string, unknown>;
  assert.equal(nested.guardianContact, '[REDACTED]');
  assert.equal(nested.authorization, '[REDACTED]');
  assert.equal(nested.safeCount, 3);
});

test('scrubPiiString strips inline emails and phone numbers from messages', () => {
  const line = formatSafeLogEntry(
    'info',
    'Lookup for patient.fake@clinic.invalid and +91 98765 43210 failed',
    { note: 'Contact rohan@example.invalid or 9000011111' }
  );

  assert.equal(line.includes('patient.fake@clinic.invalid'), false);
  assert.equal(line.includes('98765 43210'), false);
  assert.equal(line.includes('rohan@example.invalid'), false);
  assert.equal(line.includes('9000011111'), false);
  assert.ok(scrubPiiString('test@example.invalid').includes('[REDACTED_EMAIL]'));
});
