// Tchova Worker: serves the app (dist/) and delivers Web Push notifications.
// Only /api/* reaches this code (run_worker_first in wrangler.jsonc); every
// other path is served from static assets directly.
import { sendAll } from './push.js';

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function handlePush(request, env, ctx) {
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!env.PUSH_SECRET || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return json(503, { error: 'not_configured' });
  const auth = request.headers.get('Authorization') ?? '';
  if (!sameSecret(auth.replace(/^Bearer /, ''), env.PUSH_SECRET)) return json(401, { error: 'unauthorized' });
  if (Number(request.headers.get('Content-Length') ?? 0) > 200_000) return json(413, { error: 'too_large' });

  let data;
  try { data = await request.json(); } catch { return json(400, { error: 'bad_json' }); }
  const subs = Array.isArray(data?.subscriptions) ? data.subscriptions.slice(0, 200) : [];
  const n = data?.notification;
  if (!subs.length || typeof n?.title !== 'string') return json(400, { error: 'bad_request' });
  const notification = {
    title: n.title.slice(0, 120),
    body: typeof n.body === 'string' ? n.body.slice(0, 200) : '',
    // Only paths inside the app.
    url: typeof n.url === 'string' && /^\/(?!\/)/.test(n.url) ? n.url : '/',
    tag: typeof n.tag === 'string' ? n.tag.slice(0, 64) : undefined,
  };

  const result = await sendAll(env, subs, notification, { allowHttp: env.DEV_ALLOW_HTTP_PUSH === '1' });

  // Forget browsers that unsubscribed or were reset.
  if (result.gone.length && env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY) {
    ctx.waitUntil(fetch(`${env.SUPABASE_URL}/rest/v1/rpc/push_gone`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.PUSH_SECRET, endpoints: result.gone }),
    }).then((r) => { if (!r.ok) console.warn('push_gone failed', r.status); }));
  }
  return json(200, result);
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/push') return handlePush(request, env, ctx);
    if (pathname.startsWith('/api/')) return json(404, { error: 'not_found' });
    return env.ASSETS.fetch(request);
  },
};
