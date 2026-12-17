// Checks Supabase-mode token handling with a fake Supabase JWKS endpoint (ES256, like real projects).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { supabaseVerifier } from '../src/lib/auth.js';

let server, url, privateKey, verifier;

before(async () => {
  const kp = await generateKeyPair('ES256');
  privateKey = kp.privateKey;
  const jwk = { ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
  server = http.createServer((req, res) => {
    if (req.url === '/auth/v1/.well-known/jwks.json') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ keys: [jwk] })); }
    res.statusCode = 404; res.end();
  });
  await new Promise((r) => server.listen(0, r));
  url = `http://127.0.0.1:${server.address().port}`;
  verifier = supabaseVerifier({ url });
});
after(() => server.close());

const token = (claims, { iss = `${url}/auth/v1`, aud = 'authenticated', key = privateKey } = {}) =>
  new SignJWT(claims).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject(claims.sub ?? 'u-1')
    .setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime('1h').sign(key);

test('maps a Supabase phone token to claims', async () => {
  const c = await verifier.verify(await token({ sub: 'u-1', phone: '254712345678', session_id: 's-1', user_metadata: { name: ' Ann\u0007 W ' }, app_metadata: { access_code_ok: true } }));
  assert.deepEqual(c, { userId: 'u-1', phone: '+254712345678', phoneConfirmed: true, name: 'Ann W', sessionId: 's-1', accessVerified: true });
});

test('user-editable metadata cannot mark access verified', async () => {
  const c = await verifier.verify(await token({ sub: 'u-1', phone: '254712345678', user_metadata: { access_code_ok: true } }));
  assert.equal(c.accessVerified, false);
});

test('rejects wrong issuer, wrong audience, other keys, anonymous and unconfirmed phones', async () => {
  assert.equal(await verifier.verify(await token({ phone: '254712345678' }, { iss: 'https://evil.example/auth/v1' })), null);
  assert.equal(await verifier.verify(await token({ phone: '254712345678' }, { aud: 'anon' })), null);
  const other = (await generateKeyPair('ES256')).privateKey;
  assert.equal(await verifier.verify(await token({ phone: '254712345678' }, { key: other })), null);
  assert.equal(await verifier.verify(await token({ phone: '254712345678', is_anonymous: true })), null);
  assert.equal((await verifier.verify(await token({ phone: '254712345678', phone_confirmed_at: null }))).phoneConfirmed, false);
  assert.equal(await verifier.verify('x'.repeat(9000)), null);
});
