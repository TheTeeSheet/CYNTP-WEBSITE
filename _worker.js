import { COMING_SOON, GUIDES, POSTS } from './build/generated/routes.mjs';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const ADMIN_PASSWORD = 'cyntp2026';

function addSecurityHeaders(response) {
  const newResponse = new Response(response.body, response);
  newResponse.headers.set('X-Frame-Options', 'SAMEORIGIN');
  newResponse.headers.set('X-Content-Type-Options', 'nosniff');
  newResponse.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  newResponse.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  newResponse.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  return newResponse;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

async function handleDraftsAPI(request, env) {
  const url = new URL(request.url);
  const kv = env.CYNTP_DRAFTS_KV;
  const pw = env.ADMIN_PASSWORD || ADMIN_PASSWORD;

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  if (!kv) return json({ error: 'Drafts storage not configured' }, 503);

  if (request.method === 'GET') {
    const reqPw = url.searchParams.get('pw');
    if (reqPw !== pw) return json({ error: 'Unauthorized' }, 401);
    const list = await kv.list({ prefix: 'draft:' });
    const drafts = await Promise.all(
      list.keys.map(async ({ name }) => {
        const val = await kv.get(name);
        try { return JSON.parse(val); } catch { return null; }
      })
    );
    return json({ drafts: drafts.filter(Boolean) });
  }

  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid body' }, 400); }
    if (body.password !== pw) return json({ error: 'Unauthorized' }, 401);
    const post = body.post;
    if (!post?.slug) return json({ error: 'Missing slug' }, 400);
    const slug = post.slug.replace(/[^a-z0-9-]/g, '');
    if (!slug) return json({ error: 'Invalid slug' }, 400);
    await kv.put(`draft:${slug}`, JSON.stringify({ ...post, slug }));
    return json({ success: true });
  }

  if (request.method === 'DELETE') {
    const slug = url.pathname.slice('/api/drafts/'.length).replace(/[^a-z0-9-]/g, '');
    if (!slug) return json({ error: 'Missing slug' }, 400);
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid body' }, 400); }
    if (body.password !== pw) return json({ error: 'Unauthorized' }, 401);
    await kv.delete(`draft:${slug}`);
    return json({ success: true });
  }

  return json({ error: 'Method not allowed' }, 405);
}

/* Asks Cloudflare whether a Turnstile token is real. Returns 'ok', 'bad', or 'down' when we can't find out. */
async function checkTurnstile(token, request, env) {
  if (!env.TURNSTILE_SECRET_KEY) { console.error('TURNSTILE_SECRET_KEY is missing'); return 'down'; }
  if (typeof token !== 'string' || !token || token.length > 2048) return 'bad';
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: request.headers.get('CF-Connecting-IP') || undefined }),
    });
    const out = await res.json();
    if (out.success === true) return 'ok';
    const codes = out['error-codes'] || [];
    console.warn('Turnstile refused a signup', codes.join(', '));
    return codes.some(c => /secret|internal-error/.test(c)) ? 'down' : 'bad';
  } catch (err) {
    console.error('Turnstile check failed', err);
    return 'down';
  }
}

/* "/" becomes "home", "/destinations/big-cedar-lodge" becomes "destinations/big-cedar-lodge" */
const campaign = page => String(page ?? '').toLowerCase().replace(/[^a-z0-9/_-]/g, '').replace(/^\/+|\/+$/g, '').slice(0, 100) || 'home';

async function handleSubscribe(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (request.method !== 'POST') {
    return addSecurityHeaders(json({ error: 'Method not allowed.' }, 405));
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return addSecurityHeaders(json({ error: 'Invalid request body.' }, 400));
  }

  if (!body || typeof body !== 'object') return addSecurityHeaders(json({ error: 'Invalid request body.' }, 400));
  if (body.referral_note) return addSecurityHeaders(json({ success: true })); // only bots fill the hidden box

  const email = String(body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return addSecurityHeaders(json({ error: 'Invalid email address.' }, 400));
  }

  const human = await checkTurnstile(body.token, request, env);
  if (human === 'bad') return addSecurityHeaders(json({ error: 'Verification failed.' }, 403));
  if (human === 'down') return addSecurityHeaders(json({ error: 'Verification is unavailable.' }, 503));

  /* ── Beehiiv ─────────────────────────────────────────────────────────── */
  if (env.BEEHIIV_API_KEY && env.BEEHIIV_PUBLICATION_ID) {
    try {
      const res = await fetch(
        `https://api.beehiiv.com/v2/publications/${env.BEEHIIV_PUBLICATION_ID}/subscriptions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.BEEHIIV_API_KEY}`,
          },
          body: JSON.stringify({
            email,
            reactivate_existing: true,
            send_welcome_email: true,
            utm_source: 'website',
            utm_medium: 'signup-form',
            utm_campaign: campaign(body.page),
          }),
        }
      );
      if (res.ok) return addSecurityHeaders(json({ success: true }));
      console.error('Beehiiv error', res.status, await res.text().catch(() => ''));
    } catch (err) {
      console.error('Beehiiv fetch failed', err);
    }
    return addSecurityHeaders(json({ error: 'Signup failed.' }, 502));
  }

  /* ── Fallback: KV ────────────────────────────────────────────────────── */
  if (!env.EMAIL_CAPTURE_KV) {
    console.error('Newsletter signup is not configured');
    return addSecurityHeaders(json({ error: 'Signup is not configured.' }, 503));
  }
  try {
    const key = `email:${Date.now()}:${email}`;
    await env.EMAIL_CAPTURE_KV.put(key, email, { expirationTtl: 60 * 60 * 24 * 365 });
  } catch (err) {
    console.error('KV write failed', err);
    return addSecurityHeaders(json({ error: 'Signup failed.' }, 502));
  }
  return addSecurityHeaders(json({ success: true }));
}

const HOST = 'coursesyouneedtoplay.com';

const redirect = (to, status = 301) => new Response(null, { status, headers: { Location: to } });

/* Pages from the old website. Trip pages go to the matching guide once it's live, otherwise to Destinations. */
const OLD_PAGES = {
  '/about': '/cyntp-about',
  '/contact-us': '/cyntp-partner',
  '/pages/contact': '/cyntp-partner',
  '/blog/best-new-golf-course-of-2025': '/cyntp-turn',
  '/blogs/news': '/cyntp-turn',
  '/blogs/news/test-blog': '/cyntp-turn',
};
const SHOP = 'https://shop.coursesyouneedtoplay.com/';
const OLD_TRIPS = /^\/(?:golf-trips|pages\/trips)(?:\/(.*))?$/;
function oldPage(p) {
  if (Object.hasOwn(OLD_PAGES, p)) return OLD_PAGES[p];
  const trip = p.match(OLD_TRIPS);
  if (trip) {
    const slug = (trip[1] || '').replace(/-golf(-trip)?(-\d+)?$/, '');
    return GUIDES.includes(slug) ? `/destinations/${slug}` : '/cyntp-trips';
  }
  if (/^\/pages\/courses(\/|$)/.test(p)) return '/cyntp-courses';
  if (/^\/(products|collections)(\/|$)/.test(p)) return SHOP;
  return null;
}

/* Old addresses and the one place each should go. Returns null when the path is already right. */
function cleanPath(url) {
  let p = url.pathname;
  if (p === '/blog-post' || p === '/blog-post.html') {
    const slug = url.searchParams.get('slug') || '';
    return POSTS.includes(slug) ? `/turn/${slug}` : slug ? null : '/cyntp-turn';
  }
  if (p.startsWith('/admin')) return null;
  p = p.replace(/\/index(\.html)?$/, '/').replace(/\.html$/, '');
  if (p !== '/') p = p.replace(/\/+$/, '') || '/';
  const moved = { '/blog': '/cyntp-turn', '/turn': '/cyntp-turn', '/destinations': '/cyntp-trips', '/contact': '/cyntp-partner' };
  p = moved[p] || oldPage(p) || p;
  return p === url.pathname ? null : p;
}

async function handlePage(request, env, url) {
  const res = await env.ASSETS.fetch(request);
  if (res.status !== 404) {
    const out = addSecurityHeaders(res);
    if (url.pathname.startsWith('/assets/') && res.ok) out.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    if (url.hostname !== HOST || /^\/(admin|_posts)/.test(url.pathname)) out.headers.set('X-Robots-Tag', 'noindex');
    return out;
  }
  const page = await env.ASSETS.fetch(new Request(`${url.origin}/404`));
  return addSecurityHeaders(new Response(page.body, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
}

/* Partner form: emails the crew. Needs Email Routing on for the domain and INQUIRY_TO verified in Cloudflare. */
const INQUIRY_TO = 'coursesyouneedtoplay@gmail.com';
const INQUIRY_FROM = { email: 'partners@coursesyouneedtoplay.com', name: 'CYNTP Partner Form' };

async function handleInquiry(request, env) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return json({ error: 'Not allowed.' }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (!body || typeof body !== 'object') return json({ error: 'Invalid request.' }, 400);
  if (body.website) return json({ success: true }); // only bots fill the hidden box

  const line = (v, n) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n);
  const q = {
    name: line(body.name, 100), email: line(body.email, 200), company: line(body.company, 150),
    type: line(body.type, 60), message: String(body.message ?? '').trim().slice(0, 4000),
  };
  if (!q.name || !q.company || !q.message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.email)) return json({ error: 'Missing details.' }, 400);

  /* Backup copy for 90 days, so nothing is lost if an email fails. */
  try {
    await env.CYNTP_DRAFTS_KV?.put(`inquiry:${new Date().toISOString()}`, JSON.stringify(q), { expirationTtl: 60 * 60 * 24 * 90 });
  } catch (err) { console.error('Inquiry backup failed', err); }

  if (!env.EMAIL) { console.error('EMAIL binding missing'); return json({ error: 'Not configured.' }, 503); }
  try {
    await env.EMAIL.send({
      to: INQUIRY_TO, from: INQUIRY_FROM, replyTo: q.email,
      subject: `Partner inquiry: ${q.company}`,
      text: `${q.name} (${q.company})\n${q.email}\nAbout: ${q.type}\n\n${q.message}\n\nSent from the Partner page. Hit reply to answer ${q.name} directly.`,
    });
  } catch (err) {
    console.error('Inquiry email failed', err.code || '', err.message);
    return json({ error: 'Send failed.' }, 502);
  }
  return json({ success: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/subscribe') return handleSubscribe(request, env);
    if (url.pathname === '/api/inquiry') return addSecurityHeaders(await handleInquiry(request, env));
    if (url.pathname.startsWith('/api/drafts')) return addSecurityHeaders(await handleDraftsAPI(request, env));

    if (request.method === 'GET' || request.method === 'HEAD') {
      /* One host, https, one clean path, in a single hop. */
      const ours = url.hostname === HOST || url.hostname.endsWith('.' + HOST);
      const base = ours ? `https://${HOST}` : url.origin;
      const path = cleanPath(url);
      if (path === SHOP) return redirect(SHOP);
      if ((ours && url.origin !== base) || path) {
        const q = path && url.pathname.startsWith('/blog-post') ? '' : url.search;
        const r = redirect(base + (path || url.pathname) + q);
        /* Same one-hour limit as below, so old trip links can move to a guide once it's live. */
        if (path === '/cyntp-trips' && OLD_TRIPS.test(url.pathname)) r.headers.set('Cache-Control', 'public, max-age=3600');
        return r;
      }
      /* Guides we haven't written yet. Browsers may only remember this 301 for an hour,
         so nobody is stuck on the redirect once a guide goes live. */
      const soon = url.pathname.match(/^\/destinations\/([^/]+)$/);
      if (soon && COMING_SOON.includes(soon[1])) {
        const r = redirect(`${base}/cyntp-trips`);
        r.headers.set('Cache-Control', 'public, max-age=3600');
        return r;
      }
    }

    return handlePage(request, env, url);
  },
};
