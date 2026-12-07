const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { compileFunction } = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '../../../..');
const api = 'Fronted/packages/api-client/src/';
const phone = '+12025550123';

function load(file, imports, deno) {
  const filename = path.join(root, file);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  const run = compileFunction(outputText, ['module', 'exports', 'require', 'Deno'], { filename });
  run(mod, mod.exports, (name) => imports[name] ?? {}, deno);
  return mod.exports;
}

// In-memory responses at the Auth and PostgREST boundaries. No live accounts or SMS.
function fixture(initialUser) {
  let user = initialUser;
  let mobileSession;
  let pendingPhone;
  let sessionCounter = 0;
  let handleEdge;
  const qrRows = [];
  const sent = [];
  function session() {
    const n = ++sessionCounter;
    return { user: { ...user }, access_token: 'access-' + n, refresh_token: 'refresh-' + n };
  }
  function from(table) {
    const rows = table === 'qr_logins' ? qrRows : [{ id: user.id, role: 'USER' }];
    const predicates = [];
    let patch;
    return {
      insert(row) { rows.push({ id: String(rows.length + 1), consumed_at: null, ...row }); return { error: null }; },
      select() { return this; },
      update(values) { patch = values; return this; },
      eq(key, value) { predicates.push((row) => row[key] === value); return this; },
      is(key, value) { return this.eq(key, value); },
      gt(key, value) { predicates.push((row) => row[key] > value); return this; },
      maybeSingle() {
        const row = rows.find((candidate) => predicates.every((predicate) => predicate(candidate)));
        if (row && patch) Object.assign(row, patch);
        return { data: row ? { ...row } : null, error: null };
      },
    };
  }
  const auth = {
    async signUp(input) {
      user = { id: 'registered', email: input.email, email_confirmed_at: 'confirmed', user_metadata: input.options.data };
      mobileSession = session();
      return { data: { user, session: mobileSession } };
    },
    getUser() { return { data: { user: mobileSession?.user ?? null } }; },
    getSession() { return { data: { session: mobileSession } }; },
    updateUser(input) { pendingPhone = input.phone; return { data: { user } }; },
    signInWithOtp(input) {
      assert.equal(input.options.shouldCreateUser, false);
      assert.equal(input.phone, user.phone);
      sent.push(input.phone);
      return { error: null };
    },
    verifyOtp(input) {
      if (input.type === 'phone_change' && pendingPhone === input.phone && input.token === '123456') {
        user = { ...user, phone: pendingPhone, phone_confirmed_at: 'confirmed' };
      } else if (input.type === 'sms' && input.phone === user.phone && input.token === '123456') {
        // The SMS is verified for this Auth identity.
      } else if (input.type !== 'magiclink' || input.token_hash !== 'approved-hash') {
        return { data: { user: null, session: null }, error: { message: 'Invalid token' } };
      }
      return { data: { user, session: session() }, error: null };
    },
    setSession(tokens) {
      mobileSession = { ...tokens, user };
      return { data: { user, session: mobileSession }, error: null };
    },
    admin: {
      getUserById(id) { assert.equal(id, user.id); return { data: { user } }; },
      generateLink(input) {
        assert.equal(input.email, user.email);
        assert.ok(user.email_confirmed_at);
        return { data: { user, properties: { hashed_token: 'approved-hash' } } };
      },
    },
  };
  if (user) mobileSession = session();
  const sdk = { auth, from, rpc: () => ({ data: 'device-id' }) };
  const deno = { env: { get: (key) => key }, serve: (handler) => { handleEdge = handler; } };
  load('database/functions/qr-login/index.ts', { 'npm:@supabase/supabase-js@2': { createClient: () => sdk } }, deno);

  async function invoke(body) {
    const response = await handleEdge(new Request('http://localhost/qr-login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }));
    const result = await response.json();
    if (!response.ok) throw new Error(result.message ?? result.error);
    return result;
  }
  const sdkImports = {
    getSupabase: () => sdk, createPhoneVerificationClient: () => ({ auth }),
    mapAuthSession: (value) => value, invokeAnonFunction: (_, body) => invoke(body),
  };
  const enrollment = load(api + 'phoneEnrollment.ts', { './supabase': sdkImports });
  const runtime = load(api + 'gateway/runtime.ts', { '../supabase': sdkImports });
  const { dispatchSupabase } = load(api + 'supabaseGateway.ts', {
    './supabase': sdkImports, './phoneEnrollment': enrollment, './gateway/runtime': runtime,
  });
  const post = (endpoint, data) => dispatchSupabase('POST', '/accounts/' + endpoint + '/', data);
  async function scan() {
    const qr = await post('qr-login/challenges', { browser_nonce: 'private-to-browser' });
    await invoke({ action: 'scan', challenge_token: qr.challenge_token });
    return qr;
  }
  return { post, scan, enrollment, sent, qrRows, auth, getUser: () => user };
}

test('registration, phone enrollment, SMS login and one QR redemption keep the original user', async () => {
  const f = fixture();
  const { user } = await f.post('register', {
    email: 'member@example.test', password: 'sample-only',
    first_name: 'Sample', last_name: 'Member', phone_dial_code: '1', phone_number: '2025550123',
  });
  assert.equal(f.enrollment.pendingRegistrationPhone(f.getUser()), phone);
  const pending = await f.enrollment.requestPhoneEnrollment(user.id, phone);
  assert.equal(pending.type, 'phone_change');
  await assert.rejects(f.enrollment.confirmPhoneEnrollment(pending, '000000'));
  assert.equal(f.getUser().phone, undefined);
  await f.enrollment.confirmPhoneEnrollment(pending, '123456');
  assert.equal(f.enrollment.pendingRegistrationPhone(f.getUser()), null);
  await f.post('login/phone/request-otp', { phone });
  const mobile = await f.post('login/phone/verify-otp/mobile', { phone, code: '123456' });
  assert.equal(mobile.user.id, user.id);
  const qr = await f.scan();
  const results = await Promise.allSettled([f.post('web-session/activate', qr), f.post('web-session/activate', qr)]);
  assert.equal(results.filter((item) => item.status === 'fulfilled' && item.value.status === 'SIGNED_IN').length, 1);
  assert.equal(f.qrRows[0].approved_by, user.id);
  assert.equal(f.qrRows[0].status, 'consumed');
  assert.equal(f.sent.length, 1); // Login SMS only. The QR needs no second SMS.
});

test('a confirmed phone-only account can finish the same QR after a wrong SMS code', async () => {
  const f = fixture({ id: 'phone-account', phone, phone_confirmed_at: 'confirmed' });
  const qr = await f.scan();
  const first = await f.post('web-session/activate', qr);
  assert.equal(first.status, 'PHONE_OTP_REQUIRED');
  assert.equal(first.phone_hint, '0123');
  assert.deepEqual(f.sent, [phone]);
  await assert.rejects(f.post('web-session/activate', { ...qr, phone_code: '000000' }));
  assert.equal(f.qrRows[0].status, 'approved');
  assert.equal((await f.post('web-session/activate', { ...qr, phone_code: '123456' })).status, 'SIGNED_IN');
  assert.equal(f.qrRows[0].approved_by, 'phone-account');
});

test('an expired approval or a browser without the matching nonce cannot redeem the QR', async () => {
  const f = fixture({ id: 'member', email: 'member@example.test', email_confirmed_at: 'confirmed' });
  const qr = await f.scan();
  await assert.rejects(f.post('web-session/activate', { ...qr, browser_nonce: 'different-browser' }));
  f.qrRows[0].expires_at = new Date(Date.now() - 1000).toISOString();
  await assert.rejects(f.post('web-session/activate', qr));
  assert.equal(f.qrRows[0].consumed_at, null);
});

test('a phone already registered elsewhere never gets assigned from profile metadata', async () => {
  const f = fixture({ id: 'email-account', email: 'member@example.test', email_confirmed_at: 'confirmed' });
  f.auth.updateUser = () => ({ data: { user: null }, error: { code: 'phone_exists' } });
  await assert.rejects(f.enrollment.requestPhoneEnrollment('email-account', phone), /otra cuenta/);
  assert.equal(f.getUser().phone, undefined);
  assert.equal(f.sent.length, 0);
});
