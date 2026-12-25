// Firebase Cloud Messaging (HTTP v1) for the Android app, with Web Crypto only.
// FCM_SERVICE_ACCOUNT is the Firebase service account JSON (Project settings →
// Service accounts → Generate new private key), stored as a Worker secret.
import { b64urlEncode } from './push.js';

const enc = new TextEncoder();
let cached = null; // { token, expires, email }

function pemToDer(pem) {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Signed JWT the service account trades for an access token (RFC 7523). */
export async function serviceAccountJwt(account, now = Math.floor(Date.now() / 1000)) {
  const key = await crypto.subtle.importKey(
    'pkcs8', pemToDer(account.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const part = (o) => b64urlEncode(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned));
  return `${unsigned}.${b64urlEncode(sig)}`;
}

async function accessToken(account) {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.email === account.client_email && cached.expires > now + 60) return cached.token;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: await serviceAccountJwt(account, now),
    }),
  });
  if (!res.ok) throw new Error(`google token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  cached = { token: data.access_token, expires: now + (data.expires_in ?? 3600), email: account.client_email };
  return cached.token;
}

/** Sends one notification to many FCM tokens. Returns { sent, gone, failed }. */
export async function sendFcm(env, tokens, n) {
  const account = JSON.parse(env.FCM_SERVICE_ACCOUNT);
  const bearer = await accessToken(account);
  const url = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`;
  const result = { sent: 0, gone: [], failed: 0 };

  await Promise.all(tokens.map(async (token) => {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: n.title, body: n.body },
            data: { url: n.url, tag: n.tag ?? '' },
            android: {
              priority: 'high',
              collapse_key: n.tag,
              notification: { tag: n.tag, channel_id: 'messages', icon: 'ic_stat_tchova', color: '#b42f0c' },
            },
          },
        }),
      });
      if (res.ok) { result.sent++; return; }
      const text = await res.text();
      if (res.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(text)) result.gone.push(token);
      else if (res.status === 400 && /INVALID_ARGUMENT/.test(text) && /token/i.test(text)) result.gone.push(token);
      else { result.failed++; console.warn('fcm failed', res.status, text.slice(0, 200)); }
    } catch (e) {
      result.failed++;
      console.warn('fcm error', e.message);
    }
  }));
  return result;
}
