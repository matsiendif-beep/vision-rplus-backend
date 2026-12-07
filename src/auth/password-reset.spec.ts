import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JwtService } from '@nestjs/jwt';
import { RESET_PURPOSE, RESET_TOKEN_TTL, resetSecret, resetEmail } from './password-reset';

const jwt = new JwtService({});
const SECRET = 'test-secret';

test('le lien est valable tant que le mot de passe ne change pas', async () => {
  const token = await jwt.signAsync({ sub: 'u1', purpose: RESET_PURPOSE },
    { secret: resetSecret(SECRET, 'hash-A'), expiresIn: RESET_TOKEN_TTL });
  const payload = await jwt.verifyAsync(token, { secret: resetSecret(SECRET, 'hash-A') });
  assert.equal(payload.sub, 'u1');
});

test('le lien devient invalide une fois le mot de passe changé (usage unique)', async () => {
  const token = await jwt.signAsync({ sub: 'u1', purpose: RESET_PURPOSE },
    { secret: resetSecret(SECRET, 'hash-A'), expiresIn: RESET_TOKEN_TTL });
  await assert.rejects(jwt.verifyAsync(token, { secret: resetSecret(SECRET, 'hash-B') }));
});

test('un jeton de connexion ordinaire ne sert pas de lien de réinitialisation', async () => {
  const login = await jwt.signAsync({ sub: 'u1' }, { secret: SECRET });
  await assert.rejects(jwt.verifyAsync(login, { secret: resetSecret(SECRET, 'hash-A') }));
});

test('l\'email échappe le prénom', () => {
  const m = resetEmail('<b>x</b>', 'https://www.visionrplus.com/reset-password?token=t');
  assert.ok(!m.html.includes('<b>x</b>'));
  assert.ok(m.text.includes('reset-password?token=t'));
});
