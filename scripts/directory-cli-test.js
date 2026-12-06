// Adapted from cyljacky02/aigile-oss (MIT, Copyright (c) 2026 alansid).
import './test-home.mjs';
// 維運診斷 CLI（npm run ad:check / --auth）、server.js 設定啟動檢查與 admin-rescue 新格式測試。
// 用法：npm ci && node scripts/directory-cli-test.js
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createMockLdapServer, createTestPki, guidToOctets } from './test-ldap-server.js';

function runChild(args, { env, input = null, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => { child.kill(); }, timeoutMs);
    child.once('error', err => { clearTimeout(timer); reject(err); });
    child.once('close', status => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
    if (input !== null) {
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}

function requireTool(available, reason) {
  if (available) return;
  if (process.env.LDAPS_SMOKE_REQUIRED === '1') assert.fail('directory-cli-test: ' + reason);
  console.log('directory-cli-test: skipped (' + reason + ')');
  process.exit(0);
}

let ldap;
try { ldap = await import('ldapts'); } catch (e) {
  if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  requireTool(false, 'install optional ldapts with npm ci');
}

const pki = createTestPki('aigile-ad-cli-');
requireTool(Boolean(pki), 'OpenSSL CLI is required for test certificates');

const root = fileURLToPath(new URL('..', import.meta.url));
const cliPath = path.join(root, 'scripts', 'ad-check.js');

const baseDN = 'DC=example,DC=test';
const serviceDN = `CN=Service,${baseDN}`;
const serviceSecret = 'cli-service-secret-do-not-leak';
const workerGuid = 'f4c2ce4e-1f08-4358-abdc-fe3f035af4cd';
const workerSecret = 'cli-worker-secret-do-not-leak';

function makeWorker() {
  return {
    id: workerGuid,
    dn: `CN=CLI Worker,${baseDN}`,
    password: workerSecret,
    attributes: {
      objectCategory: 'person',
      objectClass: ['top', 'person', 'organizationalPerson', 'user'],
      objectGUID: guidToOctets(workerGuid),
      sAMAccountName: 'cliworker',
      userPrincipalName: 'cliworker@example.test',
      displayName: 'CLI Worker',
      userAccountControl: '512',
    },
  };
}

function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith('AD_') && !['DATABASE_URL', 'DATABASE_SCHEMA', 'AIGILE_TEST_PG_URL', 'AIGILE_TEST_PG_RUN'].includes(k)) {
      env[k] = v;
    }
  }
  return { ...env, ...extra };
}

test('ad:check 一般模式驗證 StartTLS／LDAPS、明文警告、秘密遮罩、非零 exit code 且不建立平台資料庫', async t => {
  const starttls = await createMockLdapServer(ldap, { mode: 'starttls', tlsCert: pki.localhostCert, servicePassword: serviceSecret, entries: [makeWorker()] });
  const plain = await createMockLdapServer(ldap, { mode: 'ldap', servicePassword: serviceSecret, entries: [makeWorker()] });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-cli-nodb-'));
  t.after(async () => {
    await starttls.close();
    await plain.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  // 1. StartTLS 一般模式成功，且 DATA_DIR 內不得建立 switch.db
  const okRun = await runChild([cliPath], {
    env: cleanEnv({
      DATA_DIR: dataDir,
      AD_ENABLED: 'true',
      AD_PROTOCOL: 'starttls',
      AD_DISCOVERY_MODE: 'manual',
      AD_HOST: 'localhost',
      AD_PORT: String(starttls.port),
      AD_DIRECTORY_SCOPE: 'example.test',
      AD_BASE_DN: baseDN,
      AD_BIND_DN: serviceDN,
      AD_BIND_PASSWORD: serviceSecret,
      AD_TLS_CA_PATH: pki.trustedCa,
    }),
  });
  assert.equal(okRun.status, 0, okRun.stderr + okRun.stdout);
  assert.match(okRun.stdout, /starttls/i);
  assert.match(okRun.stdout, /localhost/);
  assert.ok(!okRun.stdout.includes(serviceSecret) && !okRun.stderr.includes(serviceSecret), '輸出不得包含服務帳號密碼');
  assert.equal(fs.readdirSync(dataDir).length, 0, 'ad:check 不得建立或寫入任何平台資料');

  // 2. 明文模式明確顯示安全警告
  const plainRun = await runChild([cliPath], {
    env: cleanEnv({
      DATA_DIR: dataDir,
      AD_ENABLED: 'true',
      AD_PROTOCOL: 'ldap',
      AD_ALLOW_INSECURE: 'true',
      AD_DISCOVERY_MODE: 'manual',
      AD_HOST: '127.0.0.1',
      AD_PORT: String(plain.port),
      AD_DIRECTORY_SCOPE: 'example.test',
      AD_BASE_DN: baseDN,
      AD_BIND_DN: serviceDN,
      AD_BIND_PASSWORD: serviceSecret,
    }),
  });
  assert.equal(plainRun.status, 0, plainRun.stderr + plainRun.stdout);
  assert.match(plainRun.stdout + plainRun.stderr, /cleartext|plaintext|明文/i);
  assert.ok(!(plainRun.stdout + plainRun.stderr).includes(serviceSecret));

  // 3. 停用或設定錯誤回非零 exit code 且不洩漏密碼
  const disabledRun = await runChild([cliPath], { env: cleanEnv() });
  assert.notEqual(disabledRun.status, 0);

  const badCredRun = await runChild([cliPath], {
    env: cleanEnv({
      AD_ENABLED: 'true',
      AD_PROTOCOL: 'starttls',
      AD_DISCOVERY_MODE: 'manual',
      AD_HOST: 'localhost',
      AD_PORT: String(starttls.port),
      AD_DIRECTORY_SCOPE: 'example.test',
      AD_BASE_DN: baseDN,
      AD_BIND_DN: serviceDN,
      AD_BIND_PASSWORD: 'wrong-secret-never-print',
      AD_TLS_CA_PATH: pki.trustedCa,
    }),
  });
  assert.notEqual(badCredRun.status, 0);
  assert.ok(!(badCredRun.stdout + badCredRun.stderr).includes('wrong-secret-never-print'));

  // 4. 服務帳號無法讀取必要屬性（objectGUID／userAccountControl）時，search 階段必須失敗
  starttls.state.searchBehavior = 'malformed';
  const badAttrRun = await runChild([cliPath], {
    env: cleanEnv({
      AD_ENABLED: 'true',
      AD_PROTOCOL: 'starttls',
      AD_DISCOVERY_MODE: 'manual',
      AD_HOST: 'localhost',
      AD_PORT: String(starttls.port),
      AD_DIRECTORY_SCOPE: 'example.test',
      AD_BASE_DN: baseDN,
      AD_BIND_DN: serviceDN,
      AD_BIND_PASSWORD: serviceSecret,
      AD_TLS_CA_PATH: pki.trustedCa,
    }),
  });
  assert.notEqual(badAttrRun.status, 0);
  assert.match(badAttrRun.stdout + badAttrRun.stderr, /AD_ATTRIBUTE_READ_FAILED/);
  starttls.state.searchBehavior = 'ok';

  // 5. 自訂 AD_USER_ATTRIBUTE 但樣本缺該屬性（即使有 UPN/sAMAccountName）也必須失敗
  const missingCustomAttrRun = await runChild([cliPath], {
    env: cleanEnv({
      AD_ENABLED: 'true',
      AD_PROTOCOL: 'starttls',
      AD_DISCOVERY_MODE: 'manual',
      AD_HOST: 'localhost',
      AD_PORT: String(starttls.port),
      AD_DIRECTORY_SCOPE: 'example.test',
      AD_BASE_DN: baseDN,
      AD_BIND_DN: serviceDN,
      AD_BIND_PASSWORD: serviceSecret,
      AD_TLS_CA_PATH: pki.trustedCa,
      AD_USER_ATTRIBUTE: 'mail',
    }),
  });
  assert.notEqual(missingCustomAttrRun.status, 0);
  assert.match(missingCustomAttrRun.stdout + missingCustomAttrRun.stderr, /AD_ATTRIBUTE_READ_FAILED/);

  // 6. Base DN 下無任何符合樣本時，屬性驗證明確標示 UNVERIFIED 並顯示警告
  const savedEntries = starttls.state.entries;
  starttls.state.entries = [];
  const emptySampleRun = await runChild([cliPath], {
    env: cleanEnv({
      AD_ENABLED: 'true',
      AD_PROTOCOL: 'starttls',
      AD_DISCOVERY_MODE: 'manual',
      AD_HOST: 'localhost',
      AD_PORT: String(starttls.port),
      AD_DIRECTORY_SCOPE: 'example.test',
      AD_BASE_DN: baseDN,
      AD_BIND_DN: serviceDN,
      AD_BIND_PASSWORD: serviceSecret,
      AD_TLS_CA_PATH: pki.trustedCa,
    }),
  });
  starttls.state.entries = savedEntries;
  assert.equal(emptySampleRun.status, 0, emptySampleRun.stderr + emptySampleRun.stdout);
  assert.match(emptySampleRun.stdout, /attributes=UNVERIFIED/);
  assert.match(emptySampleRun.stdout + emptySampleRun.stderr, /WARNING:.*UNVERIFIED/);
});

test('ad:check --auth 使用相同驗證流程、拒絕 --password 參數、不回顯密碼、不寫入平台資料', async t => {
  const ldaps = await createMockLdapServer(ldap, { mode: 'ldaps', tlsCert: pki.localhostCert, servicePassword: serviceSecret, entries: [makeWorker()] });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-cli-auth-'));
  t.after(async () => {
    await ldaps.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const env = cleanEnv({
    DATA_DIR: dataDir,
    AD_ENABLED: 'true',
    AD_PROTOCOL: 'ldaps',
    AD_DISCOVERY_MODE: 'manual',
    AD_HOST: 'localhost',
    AD_PORT: String(ldaps.port),
    AD_DIRECTORY_SCOPE: 'example.test',
    AD_BASE_DN: baseDN,
    AD_BIND_DN: serviceDN,
    AD_BIND_PASSWORD: serviceSecret,
    AD_TLS_CA_PATH: pki.trustedCa,
  });

  // 禁止 --password 命令列參數
  const forbidFlag = await runChild([cliPath, '--auth', '--user', 'cliworker', '--password', workerSecret], { env });
  assert.notEqual(forbidFlag.status, 0);
  assert.ok(!(forbidFlag.stdout + forbidFlag.stderr).includes(workerSecret));

  // 正確員工帳密驗證成功（stdin 傳入密碼，不回顯）
  const okAuth = await runChild([cliPath, '--auth', '--user', 'cliworker@example.test'], { env, input: `${workerSecret}\n` });
  assert.equal(okAuth.status, 0, okAuth.stderr + okAuth.stdout);
  assert.match(okAuth.stdout, new RegExp(workerGuid));
  assert.ok(!(okAuth.stdout + okAuth.stderr).includes(workerSecret), '員工密碼絕不得出現在輸出');
  assert.ok(!(okAuth.stdout + okAuth.stderr).includes(serviceSecret), '服務帳號密碼絕不得出現在輸出');
  assert.equal(fs.readdirSync(dataDir).length, 0, '--auth 不得建立 Account、裝置或 Token');

  // 錯誤員工密碼 -> 非零 exit code 且不回顯密碼
  const badAuth = await runChild([cliPath, '--auth', '--user', 'cliworker@example.test'], { env, input: 'wrong-employee-secret-xyz\n' });
  assert.notEqual(badAuth.status, 0);
  assert.ok(!(badAuth.stdout + badAuth.stderr).includes('wrong-employee-secret-xyz'));
});
