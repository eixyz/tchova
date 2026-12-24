// Web Push delivery with Web Crypto only (no libraries):
//   RFC 8291 message encryption (aes128gcm, RFC 8188) and RFC 8292 VAPID.

const enc = new TextEncoder();

export function b64urlDecode(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export function b64urlEncode(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}

async function hkdf(salt, ikm, info, bytes) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** Encrypts `payload` (bytes) for one subscription; returns the request body. */
export async function encryptPayload(payload, { p256dh, auth }) {
  const uaPublic = b64urlDecode(p256dh);
  const authSecret = b64urlDecode(auth);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new Error('bad subscription keys');

  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));

  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // One record: the payload, then the 0x02 "last record" delimiter.
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(payload, new Uint8Array([2]))));

  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096); // record size
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

/** VAPID signing key from the base64url public key (65 bytes) and private scalar (32 bytes). */
export async function importVapidKey(publicKey, privateKey) {
  const pub = b64urlDecode(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('bad VAPID public key');
  const jwk = {
    kty: 'EC', crv: 'P-256', ext: false,
    x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33)), d: privateKey,
  };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

export async function vapidJwt(signingKey, audience, subject, now = Math.floor(Date.now() / 1000)) {
  const part = (o) => b64urlEncode(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: now + 12 * 3600, sub: subject })}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, enc.encode(unsigned));
  return `${unsigned}.${b64urlEncode(sig)}`; // Web Crypto gives raw r||s, as JWS wants
}

/**
 * Sends one notification to many subscriptions.
 * Returns { sent, gone: [endpoints the push service says no longer exist], failed }.
 */
export async function sendAll(env, subscriptions, notification, { allowHttp = false } = {}) {
  const signingKey = await importVapidKey(env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  const subject = env.VAPID_SUBJECT || 'mailto:info@eloviada.com';
  const payload = enc.encode(JSON.stringify(notification));
  const jwts = new Map(); // one token per push service
  const topic = typeof notification.tag === 'string' ? notification.tag.replace(/[^A-Za-z0-9]/g, '').slice(0, 32) : '';

  const result = { sent: 0, gone: [], failed: 0 };
  await Promise.all(subscriptions.map(async (sub) => {
    try {
      const url = new URL(sub.endpoint);
      if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) throw new Error('endpoint must be https');
      if (!jwts.has(url.origin)) jwts.set(url.origin, vapidJwt(signingKey, url.origin, subject));
      const body = await encryptPayload(payload, sub);
      const res = await fetch(sub.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `vapid t=${await jwts.get(url.origin)}, k=${env.VAPID_PUBLIC_KEY}`,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: '86400',
          Urgency: 'high',
          ...(topic ? { Topic: topic } : {}),
        },
        body,
      });
      if (res.status === 404 || res.status === 410) result.gone.push(sub.endpoint);
      else if (res.ok) result.sent++;
      else { result.failed++; console.warn('push failed', url.host, res.status, (await res.text()).slice(0, 200)); }
    } catch (e) {
      result.failed++;
      console.warn('push error', e.message);
    }
  }));
  return result;
}
