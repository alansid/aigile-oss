// Adapted from cyljacky02/aigile-oss (MIT, Copyright (c) 2026 alansid).
// 本機 LDAP／LDAPS／StartTLS 測試目錄伺服器與暫存憑證產生器（僅供測試，不連正式目錄）
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';

export const STARTTLS_OID = '1.3.6.1.4.1.1466.20037';

export function findOpenSsl() {
  const candidates = process.platform === 'win32'
    ? ['openssl', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'C:\\Program Files (x86)\\Git\\usr\\bin\\openssl.exe']
    : ['openssl'];
  for (const bin of candidates) {
    const r = spawnSync(bin, ['version'], { encoding: 'utf8' });
    if (r.status === 0) return bin;
  }
  return null;
}

export function createTestPki(prefix = 'aigile-ldap-pki-') {
  const opensslBin = findOpenSsl();
  if (!opensslBin) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const openssl = (...args) => {
    const r = spawnSync(opensslBin, args, { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || String(r.error));
  };
  const makeCa = name => {
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', `/CN=${name}`, '-keyout', `${name}.key`, '-out', `${name}.pem`);
    return path.join(dir, `${name}.pem`);
  };
  const makeCert = (name, cn, san, caName = 'trusted-ca') => {
    openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes',
      '-subj', `/CN=${cn}`, '-keyout', `${name}.key`, '-out', `${name}.csr`);
    fs.writeFileSync(path.join(dir, `${name}.ext`), `subjectAltName=${san}\nextendedKeyUsage=serverAuth\n`);
    openssl('x509', '-req', '-in', `${name}.csr`, '-CA', `${caName}.pem`, '-CAkey', `${caName}.key`,
      '-CAcreateserial', '-days', '1', '-extfile', `${name}.ext`, '-out', `${name}.pem`);
    return {
      key: fs.readFileSync(path.join(dir, `${name}.key`)),
      cert: fs.readFileSync(path.join(dir, `${name}.pem`)),
      keyPath: path.join(dir, `${name}.key`),
      certPath: path.join(dir, `${name}.pem`),
    };
  };

  const trustedCa = makeCa('trusted-ca');
  const untrustedCa = makeCa('untrusted-ca');
  const localhostCert = makeCert('localhost', 'localhost', 'DNS:localhost');
  const ipCert = makeCert('ip-127', '127.0.0.1', 'IP:127.0.0.1');
  const ip6Cert = makeCert('ip-6', '::1', 'IP:::1');
  const wrongHostCert = makeCert('wrong-host', 'other.example.test', 'DNS:other.example.test');
  const untrustedCert = makeCert('untrusted-localhost', 'localhost', 'DNS:localhost', 'untrusted-ca');

  return {
    dir,
    trustedCa,
    untrustedCa,
    localhostCert,
    ipCert,
    ip6Cert,
    wrongHostCert,
    untrustedCert,
    makeCert,
    cleanup() { fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

export function guidToOctets(id) {
  const rev = s => s.match(/../g).reverse().join('');
  const [a, b, c, d, e] = id.split('-');
  return Buffer.from(rev(a) + rev(b) + rev(c) + d + e, 'hex');
}

function evalFilter(filter, entry) {
  const type = filter.constructor.name;
  if (type === 'AndFilter') return filter.filters.every(f => evalFilter(f, entry));
  if (type === 'OrFilter') return filter.filters.some(f => evalFilter(f, entry));
  if (type === 'NotFilter') return !evalFilter(filter.filter, entry);
  const attrMap = Object.fromEntries(Object.entries(entry.attributes).map(([k, v]) => [k.toLowerCase(), v]));
  const attrName = (filter.attribute || '').toLowerCase();
  const rawVal = attrMap[attrName];
  if (type === 'PresenceFilter') return rawVal !== undefined;
  if (type === 'EqualityFilter') {
    if (rawVal === undefined) return false;
    const values = Array.isArray(rawVal) ? rawVal : [rawVal];
    if (Buffer.isBuffer(rawVal) || attrName === 'objectguid') {
      const target = Buffer.isBuffer(filter.value) ? filter.value : Buffer.from(filter.value, 'binary');
      return values.some(v => Buffer.isBuffer(v) && v.equals(target));
    }
    const target = String(filter.value).toLowerCase();
    return values.some(v => String(v).toLowerCase() === target);
  }
  return false;
}

export async function createMockLdapServer(ldap, options = {}) {
  const { BerWriter, BerReader, BindRequest, SearchRequest } = ldap;
  const {
    mode = 'ldaps', // 'ldaps' | 'ldap' | 'starttls'
    tlsCert = null,
    baseDN = 'DC=example,DC=test',
    serviceDN = `CN=Service,${baseDN}`,
    servicePassword = 'test-service-secret',
    host = '127.0.0.1',
    port = 0,
  } = options;

  const state = {
    entries: options.entries ? options.entries.map(e => ({ ...e, attributes: { ...e.attributes } })) : [],
    startTlsBehavior: options.startTlsBehavior || 'ok', // 'ok' | 'reject' | 'timeout' | 'handshake-timeout' | 'close-after-handshake'
    bindBehavior: options.bindBehavior || 'ok', // 'ok' | 'timeout' | 'drop' | 'user-timeout' | 'user-drop' | 'service-invalid-cred' | 'strong-auth-required' | 'busy' | 'unavailable'
    searchBehavior: options.searchBehavior || 'ok', // 'ok' | 'timeout' | 'busy' | 'unavailable' | 'duplicate' | 'malformed' | 'wrong-guid' | 'with-referral' | 'size-limit-one' | 'size-limit-zero'
    dropConnectionOnCount: options.dropConnectionOnCount || 0,
    delayMs: options.delayMs || 0,
    stats: {
      connections: 0,
      startTlsRequests: 0,
      serviceBinds: 0,
      userBinds: 0,
      plaintextBinds: 0,
      searches: 0,
      lastSearchFilter: null,
    },
  };

  function encodeMsg(id, op, write) {
    const w = new BerWriter();
    w.startSequence(); w.writeInt(id); w.startSequence(op);
    write(w);
    w.endSequence(); w.endSequence();
    return w.buffer;
  }
  const encodeResult = (id, op, code, diag = '') => encodeMsg(id, op, w => {
    w.writeEnumeration(code);
    w.writeString('');
    w.writeString(diag);
  });
  const encodeSearchEntry = (id, dn, attrs) => encodeMsg(id, 0x64, w => {
    w.writeString(dn);
    w.startSequence();
    for (const [key, val] of Object.entries(attrs)) {
      w.startSequence(); w.writeString(key); w.startSequence(0x31);
      const list = Array.isArray(val) ? val : [val];
      for (const item of list) {
        if (Buffer.isBuffer(item)) w.writeBuffer(item, 0x04);
        else w.writeString(String(item));
      }
      w.endSequence(); w.endSequence();
    }
    w.endSequence();
  });
  const encodeSearchRef = (id, uri) => encodeMsg(id, 0x73, w => { w.writeString(uri); });

  const sockets = new Set();

  function attachLdapHandler(rawSocket, encrypted) {
    let activeSocket = rawSocket;
    let isEncrypted = encrypted;
    let serviceBound = false;
    let pending = Buffer.alloc(0);

    const onData = async chunk => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 2) {
        const r = new BerReader(pending);
        const lenOctets = r.buffer[1] & 128 ? r.buffer[1] & 127 : 0;
        if (pending.length < 2 + lenOctets) return;
        r.readSequence();
        const end = r.offset + r.length;
        if (pending.length < end) return;
        const id = r.readInt();
        const op = r.peek();
        pending = pending.subarray(end);

        if (op === 0x42) { activeSocket.end(); return; } // UnbindRequest
        if (state.delayMs > 0) await new Promise(res => setTimeout(res, state.delayMs));
        if (activeSocket.destroyed) return;

        r.readSequence(op);

        // ExtendedRequest (0x77) - StartTLS
        if (op === 0x77) {
          state.stats.startTlsRequests++;
          const oid = r.readString(0x80);
          if (oid !== STARTTLS_OID || mode !== 'starttls' || state.startTlsBehavior === 'reject') {
            activeSocket.write(encodeResult(id, 0x78, 52, 'StartTLS unavailable'));
            continue;
          }
          if (state.startTlsBehavior === 'timeout') continue;
          activeSocket.write(encodeResult(id, 0x78, 0));
          if (state.startTlsBehavior === 'handshake-timeout') {
            activeSocket.removeListener('data', onData);
            return;
          }
          activeSocket.removeListener('data', onData);
          const tlsSocket = new tls.TLSSocket(activeSocket, {
            isServer: true,
            key: tlsCert.key,
            cert: tlsCert.cert,
          });
          sockets.add(tlsSocket);
          tlsSocket.on('close', () => sockets.delete(tlsSocket));
          tlsSocket.on('error', () => {});
          activeSocket = tlsSocket;
          isEncrypted = true;
          pending = Buffer.alloc(0);
          if (state.startTlsBehavior === 'close-after-handshake') {
            tlsSocket.once('secure', () => { tlsSocket.end(); tlsSocket.destroy(); });
            return;
          }
          tlsSocket.on('data', onData);
          return;
        }

        // BindRequest (0x60)
        if (op === 0x60) {
          const req = new BindRequest({ messageId: id });
          req.parse(r);
          if (!isEncrypted) state.stats.plaintextBinds++;
          const isService = req.dn === serviceDN;
          if (isService) state.stats.serviceBinds++;
          else state.stats.userBinds++;

          if (state.bindBehavior === 'timeout') continue;
          if (state.bindBehavior === 'drop') { activeSocket.destroy(); return; }
          if (!isService && state.bindBehavior === 'user-timeout') continue;
          if (!isService && state.bindBehavior === 'user-drop') { activeSocket.destroy(); return; }
          if (state.bindBehavior === 'busy') { activeSocket.write(encodeResult(id, 0x61, 51, 'Server busy')); continue; }
          if (state.bindBehavior === 'unavailable') { activeSocket.write(encodeResult(id, 0x61, 52, 'Server unavailable')); continue; }
          if (state.bindBehavior === 'strong-auth-required') { activeSocket.write(encodeResult(id, 0x61, 8, 'Strong auth required')); continue; }
          if (isService && state.bindBehavior === 'service-invalid-cred') {
            activeSocket.write(encodeResult(id, 0x61, 49, 'Invalid service credentials'));
            continue;
          }

          if (isService) {
            serviceBound = req.password === servicePassword;
            activeSocket.write(encodeResult(id, 0x61, serviceBound ? 0 : 49, serviceBound ? '' : 'Invalid credentials'));
            continue;
          }
          const matchedUser = state.entries.find(e => req.dn.toLowerCase() === `{${e.id.toLowerCase()}}` && req.password === e.password);
          activeSocket.write(encodeResult(id, 0x61, matchedUser ? 0 : 49, matchedUser ? '' : 'Invalid credentials'));
          continue;
        }

        // SearchRequest (0x63)
        if (op === 0x63) {
          state.stats.searches++;
          if (!serviceBound) {
            activeSocket.write(encodeResult(id, 0x65, 1, 'Operations error: bind required'));
            continue;
          }
          const req = new SearchRequest({ messageId: id });
          req.parse(r);
          state.stats.lastSearchFilter = req.filter;

          if (state.searchBehavior === 'timeout') continue;
          if (state.searchBehavior === 'busy') { activeSocket.write(encodeResult(id, 0x65, 51, 'Busy')); continue; }
          if (state.searchBehavior === 'unavailable') { activeSocket.write(encodeResult(id, 0x65, 52, 'Unavailable')); continue; }
          if (req.baseDN.toLowerCase() !== baseDN.toLowerCase()) {
            activeSocket.write(encodeResult(id, 0x65, 32, 'No such object'));
            continue;
          }

          const matches = state.entries.filter(e => evalFilter(req.filter, e));
          if (state.searchBehavior === 'with-referral') {
            activeSocket.write(encodeSearchRef(id, 'ldap://other.forest.invalid/DC=other,DC=invalid'));
          }
          if (state.searchBehavior === 'size-limit-one') {
            if (matches.length > 0) activeSocket.write(encodeSearchEntry(id, matches[0].dn, matches[0].attributes));
            activeSocket.write(encodeResult(id, 0x65, 4, 'Size limit exceeded'));
            continue;
          }
          if (state.searchBehavior === 'size-limit-zero') {
            activeSocket.write(encodeResult(id, 0x65, 4, 'Size limit exceeded'));
            continue;
          }
          if (state.searchBehavior === 'duplicate' && matches.length > 0) {
            activeSocket.write(encodeSearchEntry(id, matches[0].dn, matches[0].attributes));
            activeSocket.write(encodeSearchEntry(id, `CN=Dup,${baseDN}`, matches[0].attributes));
          } else if (state.searchBehavior === 'malformed' && matches.length > 0) {
            activeSocket.write(encodeSearchEntry(id, matches[0].dn, { ...matches[0].attributes, userAccountControl: 'invalid' }));
          } else if (state.searchBehavior === 'wrong-guid' && matches.length > 0) {
            const fakeGuid = '11111111-2222-3333-4444-555555555555';
            activeSocket.write(encodeSearchEntry(id, matches[0].dn, { ...matches[0].attributes, objectGUID: guidToOctets(fakeGuid) }));
          } else {
            for (const match of matches) {
              activeSocket.write(encodeSearchEntry(id, match.dn, match.attributes));
            }
          }
          activeSocket.write(encodeResult(id, 0x65, 0));
        }
      }
    };

    rawSocket.on('data', onData);
  }

  let rawConnections = 0;
  const server = mode === 'ldaps'
    ? tls.createServer({ key: tlsCert.key, cert: tlsCert.cert }, socket => {
      state.stats.connections++;
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.on('error', () => {});
      attachLdapHandler(socket, true);
    })
    : net.createServer(socket => {
      state.stats.connections++;
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.on('error', () => {});
      attachLdapHandler(socket, false);
    });

  server.on('connection', rawSocket => {
    rawConnections++;
    if (state.dropConnectionOnCount && rawConnections === state.dropConnectionOnCount) {
      rawSocket.destroy();
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  return {
    port: server.address().port,
    host,
    state,
    async close() {
      for (const s of sockets) s.destroy();
      if (server.listening) await new Promise(resolve => server.close(resolve));
    },
  };
}
