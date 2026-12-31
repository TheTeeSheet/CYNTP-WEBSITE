// Builds the whole site into dist/. Cloudflare runs this on every deploy (see [build] in wrangler.toml).
// Content lives in data/, destinations/data.json and _posts/. No npm install needed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { renderBody, imageId, esc, img, fixUrl } from './post-body.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = p => JSON.parse(read(p));

const site = json('data/site.json');
const courses = json('data/courses.json');
const top10 = json('data/top10.json');
const trips = json('data/trips.json');
const dests = json('destinations/data.json');

/* ── Derived content. Every count on the site comes from here. ── */
const isLive = d => Boolean(d.the_take && d.the_take.length);
const bySlug = Object.fromEntries(dests.map(d => [d.slug, d]));
const cards = trips.filter(t => bySlug[t.slug]).map(t => ({ ...t, ...pick(bySlug[t.slug], 'name', 'state', 'hero_image'), live: isLive(bySlug[t.slug]) }));
// A destination added to data.json but not trips.json still shows up.
for (const d of dests) if (!cards.some(c => c.slug === d.slug)) cards.push({ slug: d.slug, type: '', line: d.tagline, favorite: false, ...pick(d, 'name', 'state', 'hero_image'), live: isLive(d) });
cards.sort((a, b) => b.live - a.live);
const live = cards.filter(c => c.live);
const courseById = Object.fromEntries(courses.map(c => [c.id, c]));
const NOT_US = ['Scotland', 'Ireland', 'Dominican Republic'];
const regions = [...new Set(courses.map(c => c.state))].sort();
const usStates = regions.filter(r => !NOT_US.includes(r)).length;
const THE = { 'Dominican Republic': 'the Dominican Republic' };
const abroad = NOT_US.filter(c => courses.some(k => k.state === c)); // only countries we have courses in
const courseLine = `${courses.length} courses in ${usStates} states, ${abroad.slice(0, -1).map(c => THE[c] || c).join(', ')}${abroad.length > 1 ? ' and ' : ''}${THE[abroad.at(-1)] || abroad.at(-1)}`;
const TYPE = { resort: 'Resort', beach: 'Beach', desert: 'Desert', links: 'Links', parkland: 'Parkland' };
const CATEGORY = { 'trip-guide': 'Trip guide', 'course-review': 'Course review', lifestyle: 'Lifestyle' };
const AUTHORS = { Cameron: 'Cameron Ream', Noah: 'Noah Miller', Beau: 'Beau Jordan' };

const posts = json('_posts/index.json').flatMap(p => {
  const f = `_posts/${p.slug}.json`;
  if (!fs.existsSync(path.join(ROOT, f))) { console.warn(`! ${f} is missing, skipping that post`); return []; }
  const full = { ...p, ...json(f) };
  full.author = AUTHORS[full.author] || full.author || 'CYNTP';
  return [full];
}).sort((a, b) => b.date.localeCompare(a.date));

function pick(o, ...k) { return Object.fromEntries(k.map(x => [x, o[x]])); }
const courseName = n => n.replace(/\s+—\s+/g, ': ');
const fmtDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const abs = p => site.url + p;
const ld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const og = u => {
  const src = img(u || site.og_image, 'f_jpg,c_fill,w_1200,h_630');
  return src?.startsWith('/') ? abs(src) : src;
};

/* ── Output helpers ── */
fs.mkdirSync(DIST, { recursive: true });
for (const f of fs.readdirSync(DIST)) if (f !== '.gitkeep') fs.rmSync(path.join(DIST, f), { recursive: true });
const write = (p, s) => { const f = path.join(DIST, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
fs.cpSync(path.join(ROOT, 'static'), DIST, { recursive: true });
for (const f of ['favicon.ico', 'favicon-16x16.png', 'favicon-32x32.png', 'apple-touch-icon.png', 'robots.txt']) fs.copyFileSync(path.join(ROOT, f), path.join(DIST, f));
const ver = f => `${f}?v=${crypto.createHash('sha1').update(fs.readFileSync(path.join(DIST, f))).digest('hex').slice(0, 8)}`;
const CSS = ver('/assets/site.css'), JS = ver('/assets/site.js');

/* ── Shared page parts ── */
const ORG = { '@type': 'Organization', '@id': abs('/#org'), name: site.name, alternateName: 'CYNTP', url: abs('/'), logo: abs('/assets/logo-square.png'), email: site.email, sameAs: [...Object.values(site.social), site.newsletter] };
const NAV = [['/cyntp-trips', 'Destinations'], ['/cyntp-courses', 'Courses'], ['/cyntp-turn', 'The Turn'], ['/cyntp-about', 'About']];

const header = active => {
  const a = ([h, t], cls = '') => `<a href="${h}"${cls}${h === active ? ' aria-current="page"' : ''}>${t}</a>`;
  return `<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <a class="brand" href="/"><img src="/assets/logo.webp" width="55" height="48" alt="Courses You Need to Play"><span aria-hidden="true">Courses You Need to Play</span></a>
  <button class="menu-btn" type="button" aria-expanded="false" aria-controls="nav">Menu</button>
  <nav id="nav" aria-label="Main">${NAV.map(n => a(n)).join('')}${a(['/cyntp-partner', 'Partner'], ' class="quiet"')}</nav>
</header>`;
};

const ext = (h, t) => `<a href="${esc(h)}" target="_blank" rel="noopener">${t}</a>`;
const FOOTER = `<footer class="site-footer">
  <div class="wrap foot-grid">
    <div><img src="/assets/logo.webp" width="83" height="72" alt="" loading="lazy"><p class="foot-name">Courses You Need to Play</p><p>Three friends who play a lot of golf and tell you which trips are worth it.</p></div>
    <nav aria-label="Site"><h2>Site</h2><ul>${NAV.map(([h, t]) => `<li><a href="${h}">${t}</a></li>`).join('')}<li><a href="/cyntp-partner">Partner</a></li></ul></nav>
    <nav aria-label="Destinations" class="foot-dest"><h2>Destinations</h2><ul>${live.map(c => `<li><a href="/destinations/${c.slug}">${esc(c.name)}</a></li>`).join('')}</ul></nav>
    <nav aria-label="Follow"><h2>Follow</h2><ul>${Object.entries(site.social).map(([t, h]) => `<li>${ext(h, t)}</li>`).join('')}<li>${ext(site.newsletter, 'Newsletter')}</li><li><a href="mailto:${site.email}">Email us</a></li></ul></nav>
  </div>
  <p class="wrap foot-legal">&copy; ${new Date().getFullYear()} Sharp Golf LLC</p>
</footer>`;

// Public Turnstile key, kept in wrangler.toml. The environment variable is for local tests with Cloudflare's test keys.
const TURNSTILE_KEY = process.env.TURNSTILE_SITE_KEY || fs.readFileSync('wrangler.toml', 'utf8').match(/^TURNSTILE_SITE_KEY\s*=\s*"([^"]+)"/m)?.[1];
if (!TURNSTILE_KEY) throw new Error('TURNSTILE_SITE_KEY is missing from wrangler.toml, so newsletter signups would all be refused');

const SIGNUP = `<section class="signup" aria-labelledby="signup-h"><div class="wrap signup-in">
  <img class="albi" src="/assets/albi.webp" width="900" height="787" alt="" loading="lazy">
  <div><h2 id="signup-h">Get our top 6 golf trips</h2><p>Sign up and we'll send them right over. After that, you'll get new trips and course reviews by email.</p>
  <form class="signup-form" action="${site.newsletter}" data-fallback="${site.newsletter}" novalidate>
    <label for="signup-email">Email address</label>
    <div class="field"><input id="signup-email" type="email" name="email" autocomplete="email" required><button type="submit">Sign up</button></div>
    <div class="hp" aria-hidden="true"><label for="signup-note">Leave this empty</label><input id="signup-note" type="text" name="referral_note" tabindex="-1" autocomplete="off"></div>
    <div class="bot-check" data-sitekey="${TURNSTILE_KEY}"></div>
    <p class="form-msg" role="status"></p>
  </form></div>
</div></section>`;

const GA = /^G-[A-Z0-9]+$/.test(site.ga4_id) ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${site.ga4_id}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${site.ga4_id}');</script>` : '';
if (!GA) console.warn('! No GA4 ID in data/site.json, so the Analytics tag is off');

const pages = [];
function page({ url, file, title, desc, image, active, body, schema = [], crumbs, type = 'website', lastmod, preload = '', bodyClass = '', index = true, bare = false }) {
  const canonical = abs(url);
  if (crumbs) schema.push({ '@type': 'BreadcrumbList', itemListElement: crumbs.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: abs(u) })) });
  write(file, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${index ? `<link rel="canonical" href="${canonical}">` : '<meta name="robots" content="noindex">'}
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${site.name}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(og(image))}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="${site.x_handle}">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://res.cloudinary.com">
<link rel="preload" href="/assets/fonts/archivo-condensed-800.woff2" as="font" type="font/woff2" crossorigin>
${preload}<link rel="stylesheet" href="${CSS}">
${GA}
${schema.length ? ld({ '@context': 'https://schema.org', '@graph': schema }) : ''}
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}>
${bare ? '' : header(active)}
<main id="main">
${body}
</main>
${bare ? '' : FOOTER}
<script src="${JS}" defer></script>
</body>
</html>
`);
  if (index) pages.push({ url, lastmod, title, desc });
}

const pic = (url, alt, w, h, { eager = false, cls = '', t } = {}) =>
  `<img src="${esc(img(url, t || `c_fill,w_${w},h_${h}`))}" alt="${esc(alt)}" width="${w}" height="${h}"${cls ? ` class="${cls}"` : ''}${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;

// Photo tile with the words on the picture. The first tile in a grid is the big one.
function destCard(c, n, level = 3) {
  const big = n === 0;
  const inner = `${pic(c.hero_image, `${c.name}, ${c.state}`, big ? 1200 : 800, big ? 900 : 600)}
    <div class="tile-text"><h${level}>${esc(c.name)}</h${level}>
    <p>${esc(c.line)}</p>
    <p class="meta">${[c.state !== c.name && c.state, TYPE[c.type], c.favorite && '<span class="fav">CYNTP Favorite</span>', !c.live && '<span class="soon-tag">Coming Soon</span>'].filter(Boolean).join(' · ')}</p></div>`;
  return `<li class="card tile${big ? ' lead' : ''}${c.live ? '' : ' soon'}" data-type="${c.type}">${c.live ? `<a href="/destinations/${c.slug}">${inner}</a>` : `<div>${inner}</div>`}</li>`;
}
// Descriptions of The Turn photos live in data/image-alt.json, keyed by Cloudinary file name.
const ALTS = json('data/image-alt.json');
const altFor = (url, fallback) => ALTS[imageId(url)] || fallback;
const postCard = (p, level = 3, lead = false) => `<li class="card story${lead ? ' lead' : ''}" data-type="${esc(p.category)}"><a href="/turn/${p.slug}">
    ${pic(p.image, altFor(p.image, p.title), lead ? 1200 : 800, lead ? 800 : 534)}
    <div><h${level}>${esc(p.title)}</h${level}>
    <p>${esc(p.excerpt)}</p>
    <p class="meta">${esc(p.author)}, ${fmtDate(p.date)}</p></div></a></li>`;
// Full-width photo with the page title on it. crop/cropSmall pick a part of the photo (Cloudinary c_crop) for desktop and phones.
const photoHero = (src, alt, inner, cls = '', w = 1800, { crop = '', cropSmall = '' } = {}) => `<section class="photo-hero${cls}">
  <picture><source media="(max-width: 700px)" srcset="${esc(img(src, cropSmall + 'c_fill,w_900,h_1000'))}">${pic(src, alt, w, Math.round(w * 0.5167), { eager: true, t: `${crop}c_fill,w_${w},h_${Math.round(w * 0.5167)}` })}</picture>
  <div class="wrap">${inner}</div>
</section>`;
const filters = (label, opts) => `<div class="filters" role="group" aria-label="${label}">${[['all', 'All'], ...opts].map(([v, t], i) => `<button type="button" data-filter="${v}" aria-pressed="${i === 0}">${t}</button>`).join('')}</div>`;

/* ── Homepage ── */
const UP = 'https://res.cloudinary.com/dak67vton/image/upload/';
const VID = 'https://res.cloudinary.com/dak67vton/video/upload/';
const VIDFILE = 'v1776690575/Hero_Video_1080_yfmeze';
const poster = `${VID}so_1,c_limit,w_1600,q_auto,f_jpg/${VIDFILE}.jpg`;
page({
  url: '/', file: 'index.html', active: '/', bodyClass: 'home',
  title: 'Courses You Need to Play | Golf Trip Guides and Course Reviews',
  desc: `Golf trip guides and course ratings from three friends who actually play. ${courses.length} courses rated and ${live.length} destination guides.`,
  schema: [ORG, { '@type': 'WebSite', '@id': abs('/#site'), name: site.name, alternateName: 'CYNTP', url: abs('/'), publisher: { '@id': abs('/#org') } }],
  preload: `<link rel="preload" href="/assets/fonts/anton-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>\n<link rel="preload" as="image" href="${poster}">\n`,
  body: `<section class="hero">
  <img src="${poster}" alt="" width="1600" height="900" fetchpriority="high">
  <video muted loop playsinline preload="none" aria-hidden="true" data-src="${VID}q_auto:eco,c_limit,w_1280,ac_none/${VIDFILE}.mp4" data-webm="${VID}vc_vp9,q_auto:good,c_limit,w_1280,ac_none/${VIDFILE}.webm"></video>
  <div class="wrap hero-copy">
    <h1>Courses <br><span class="paint">You Need</span> To Play</h1>
    <p>Built by three guys who play too much golf and will tell you exactly what's worth your money.</p>
    <p><a class="btn" href="/cyntp-trips">See the destinations</a></p>
  </div>
</section>
<section class="wrap block">
  <div class="block-head"><h2>Where to play next</h2><a href="/cyntp-trips">All destinations</a></div>
  <ul class="tiles">${live.slice(0, 9).map((c, i) => destCard(c, i)).join('\n')}</ul>
</section>
<section class="dark"><div class="wrap block">
  <div class="block-head"><h2>Latest from The Turn</h2><a href="/cyntp-turn">All posts</a></div>
  <ul class="stories">${posts.slice(0, 3).map((p, i) => postCard(p, 3, i === 0)).join('\n')}</ul>
</div></section>
${SIGNUP}`
});

/* ── Destinations ── */
page({
  url: '/cyntp-trips', file: 'cyntp-trips.html', active: '/cyntp-trips',
  title: 'Golf Trip Destinations and Guides | Courses You Need to Play',
  desc: `${live.length} golf trip guides from trips we took ourselves: which courses to play, where to stay, what it costs and what to skip.`,
  image: live[0].hero_image,
  schema: [{ '@type': 'CollectionPage', name: 'Golf trip destinations', url: abs('/cyntp-trips'), publisher: ORG, mainEntity: { '@type': 'ItemList', itemListElement: live.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, url: abs('/destinations/' + c.slug) })) } }],
  bodyClass: 'over',
  body: `${photoHero(bySlug['gamble-sands'].hero_image, 'Gamble Sands above the Columbia River in Washington', `<h1>Destinations</h1><p>Which courses to play, where to stay, what it costs and what to skip. ${live.length} guides are up and ${cards.length - live.length} more are on the way.</p>`)}
<section class="wrap block" data-filterable>
  ${filters('Filter destinations by type', Object.entries(TYPE))}
  <ul class="tiles">${cards.map((c, i) => destCard(c, i, 2)).join('\n')}</ul>
</section>
<section class="wrap block narrow-note"><h2>Want a trip we haven't covered?</h2><p>Email us at <a href="mailto:${site.email}?subject=Golf%20trip%20question">${site.email}</a> and tell us where your group wants to go.</p></section>`
});

/* ── Destination guides ── */
const paras = v => (Array.isArray(v) ? v : [v]).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('\n');
const firstSentence = t => (String(t).match(/^.*?[.!?](?=\s+[A-Z]|$)/) || [String(t)])[0];
for (const c of live) {
  const d = bySlug[c.slug];
  const kb = d.know_before || [];
  const fact = (label, ...keys) => { const k = kb.find(x => keys.some(y => x.label.toLowerCase().includes(y))); return k ? [label, k.glance || firstSentence(k.value)] : null; };
  const facts = [['Courses', String(d.courses.length)], fact('Best time', 'best time', 'season'), fact('Fly into', 'fly into', 'airport'), fact('Budget', 'budget', 'cost')].filter(Boolean);
  const section = (h, inner, cls = '') => inner ? `<section class="wrap guide-sec${cls}"><h2>${h}</h2><div>${inner}</div></section>` : '';
  const country = { Ireland: 'IE', Scotland: 'GB', 'Dominican Republic': 'DO' }[d.state] || 'US';
  const out = h => `target="_blank" rel="noopener sponsored" href="${esc(fixUrl(h))}"`;
  const courseHTML = d.courses.map(k => {
    const shots = k.images?.length ? k.images : k.image ? [k.image] : [];
    return `<article class="course">
      ${shots[0] ? pic(shots[0], `${k.name} at ${d.name}`, 1000, 667) : ''}
      ${shots.length > 1 ? `<div class="shots" data-gallery>${shots.slice(1).map((s, i) => `<a href="${esc(img(s, 'c_limit,w_1600'))}">${pic(s, `${k.name}, photo ${i + 2}`, 300, 200)}</a>`).join('')}</div>` : ''}
      <h3>${esc(courseName(k.name))}</h3>
      ${k.designer ? `<p class="meta">${esc(k.designer)}</p>` : ''}
      <p>${esc(k.description)}</p>${k.verdict ? `<p><strong>${esc(k.verdict)}</strong></p>` : ''}
    </article>`;
  }).join('\n');
  const also = (d.also_worth_playing || []).length ? `<h3 class="also">Also worth playing</h3>${d.also_worth_playing.map(a => `<p><strong>${esc(a.name)}</strong>, ${esc(a.meta)}. ${esc(a.description)}</p>`).join('')}` : '';
  const gallery = (d.gallery || []).filter(g => g?.url);
  page({
    url: `/destinations/${d.slug}`, file: `destinations/${d.slug}.html`, active: '/cyntp-trips', type: 'article',
    title: `${d.name} Golf Trip Guide | Courses You Need to Play`,
    desc: d.meta_description || d.tagline, image: d.hero_image,
    crumbs: [['Home', '/'], ['Destinations', '/cyntp-trips'], [d.name, `/destinations/${d.slug}`]],
    schema: [{ '@type': 'Article', headline: `${d.name} Golf Trip Guide`, description: d.meta_description || d.tagline, image: og(d.hero_image), url: abs(`/destinations/${d.slug}`), mainEntityOfPage: abs(`/destinations/${d.slug}`), author: ORG, publisher: ORG,
      about: { '@type': 'TouristDestination', name: d.name, touristType: 'Golfers', address: { '@type': 'PostalAddress', ...(country === 'US' ? { addressRegion: d.state } : {}), addressCountry: country }, includesAttraction: d.courses.map(k => ({ '@type': 'GolfCourse', name: k.name })) } }],
    bodyClass: 'over',
    body: `<div class="guide">
${photoHero(d.hero_image, `${d.name}, ${d.state}`, `<p class="crumb"><a href="/cyntp-trips">Destinations</a></p><h1>${esc(d.name)}</h1><p>${esc(d.tagline)}</p>
${d.trip_booking_link ? `<p><a class="btn" ${out(d.trip_booking_link)}>${esc(d.trip_booking_text || 'Book the trip')}</a></p>` : ''}`, ' tall')}
<div class="facts-band"><dl class="wrap facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>
${section('The Take', paras(d.the_take), ' take')}
${section('The Courses', courseHTML + also)}
${section('Where to Stay', d.where_to_stay ? paras(d.where_to_stay) + (d.booking_link ? `<p><a ${out(d.booking_link)}>${esc((d.booking_text || 'Book your stay').replace(/\s*→\s*$/, ''))}</a></p>` : '') : '')}
${section('The Setup', (d.setup || []).map(s => `<h3>${esc(s.label.toLowerCase().replace(/^\w/, x => x.toUpperCase()))}</h3><p>${esc(s.itinerary)}</p>`).join(''))}
${section('Know Before You Go', kb.length ? `<dl class="kbyg">${kb.map(k => `<div><dt>${esc(k.label.toLowerCase().replace(/^\w/, x => x.toUpperCase()))}</dt><dd>${esc(k.value)}</dd></div>`).join('')}</dl>` : '')}
${section('What to Skip', (d.what_to_skip || []).map(s => `<p><strong>${esc(s.lead)}</strong> ${esc(s.detail)}</p>`).join(''), ' skip')}
${d.trip_booking_link ? section('Book this trip', `<p>Our partner Tee Times USA packages the full ${esc(d.name)} trip with lodging, rounds and cart included.</p><p><a class="btn" ${out(d.trip_booking_link)}>${esc(d.trip_booking_text || 'Book the trip')}</a></p>`) : ''}
${gallery.length ? `<section class="wrap block"><h2>From the Trip</h2><div class="gallery" data-gallery>${gallery.map((g, i) => `<a href="${esc(img(g.url, 'c_limit,w_1600'))}">${pic(g.url, g.caption || `${d.name} trip photo ${i + 1}`, 600, 600)}</a>`).join('')}</div></section>` : ''}
</div>
${SIGNUP}`
  });
}

/* ── Courses ── */
const guideLink = (c, text) => c.post ? `<a href="/turn/${c.post}">${text}</a>` : c.guide && bySlug[c.guide] && isLive(bySlug[c.guide]) ? `<a href="/destinations/${c.guide}">${text}</a>` : text;
const stars = r => Number(r).toFixed(1);
// 11 to 20: the highest-rated courses not in the hand-picked Top 10 (ties go alphabetically)
const nextFirst = json('data/next10.json').first.map(id => courseById[id]).filter(c => c && !top10.some(t => t.id === c.id));
const next10 = [...nextFirst, ...courses.filter(c => !top10.some(t => t.id === c.id) && !nextFirst.includes(c)).sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name))].slice(0, 10);
const place = c => `${c.city}, ${c.state}`;
page({
  url: '/cyntp-courses', file: 'cyntp-courses.html', active: '/cyntp-courses',
  title: `Golf Course Ratings: Our Top 10 and All ${courses.length} We've Played | CYNTP`,
  desc: `Our 10 favorite golf courses, plus CYNTP ratings and prices for ${courseLine}.`,
  image: top10[0].image,
  schema: [{ '@type': 'ItemList', name: 'CYNTP Top 10 golf courses', url: abs('/cyntp-courses'), itemListElement: top10.map((t, i) => { const c = courseById[t.id]; return { '@type': 'ListItem', position: i + 1, item: { '@type': 'GolfCourse', name: courseName(c.name), image: img(t.image, 'c_fill,w_900,h_600'), address: place(c), review: { '@type': 'Review', author: ORG, reviewBody: t.why, reviewRating: { '@type': 'Rating', ratingValue: c.rating, bestRating: 10, worstRating: 1 } } } }; }) }],
  bodyClass: 'over',
  body: `${photoHero(UP + 'Screenshot_2025-09-23_at_9.27.49_AM_wz4ios.jpg', 'Noah and his caddie walking up the 18th at Doonbeg in Ireland at sunset', `<h1>Courses</h1><p>We've played ${courseLine}. Here are our 10 favorites, followed by every one of them with our rating out of 10.</p>`, ' narrow', 2400, { crop: 'c_crop,x_0,y_620,w_2520,h_1302/', cropSmall: 'c_crop,x_1120,y_800,w_1019,h_1132/' })}
<div class="dark"><section class="wrap block" aria-labelledby="top10"><h2 id="top10">Our Top 10</h2>
<ol class="top10">${top10.map((t, i) => { const c = courseById[t.id]; return `<li>
  <div class="shot">${pic(t.image, t.alt, 900, 600, { eager: i === 0, t: 'q_auto:eco,c_fill,w_900,h_600' })}<p class="rating"><span class="sr">CYNTP rating </span>${stars(c.rating)}</p></div>
  <div><h3>${i + 1}. ${esc(courseName(c.name))}</h3>
  <p class="meta">${esc(c.state)}</p>
  <p>${esc(t.why)}</p>
  ${c.guide ? `<p><a href="/destinations/${c.guide}">${esc(bySlug[c.guide].name)} guide</a></p>` : ''}</div></li>`; }).join('\n')}</ol>
<ol class="rows next10" start="11" aria-label="Our next 10">${next10.map((c, i) => `<li><span class="r-name"><span class="r-num">${i + 11}.</span> ${guideLink(c, esc(courseName(c.name)))}</span><span class="r-city">${esc(c.city)}, ${esc(c.state)}</span><span class="r-rate">${stars(c.rating)}</span><span class="r-price">${c.price}</span></li>`).join('')}</ol></section></div>
<section class="wrap block" id="all" aria-labelledby="every"><h2 id="every">Every Course We've Played</h2>
<p class="list-note">Prices run from $ (cheap) to $$$$$ (save up). Tap a linked course to read more about it.</p>
<form class="list-tools" role="search" onsubmit="return false"><div><label for="q">Search</label><input id="q" type="search" placeholder="Course or city" autocomplete="off"></div>
<div><label for="state">State or country</label><select id="state"><option value="">All</option>${regions.map(r => `<option>${esc(r)}</option>`).join('')}</select></div></form>
<p class="count" role="status">${courses.length} courses</p>
<div id="course-list">${regions.map(r => `<section data-state="${esc(r)}"><h3>${esc(r)}</h3><ul class="rows">${courses.filter(c => c.state === r).sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name)).map(c => `<li><span class="r-name">${guideLink(c, esc(courseName(c.name)))}</span><span class="r-city">${esc(c.city)}</span><span class="r-rate">${stars(c.rating)}</span><span class="r-price">${c.price}</span></li>`).join('')}</ul></section>`).join('\n')}</div>
<p id="no-match" hidden>Nothing matches that. Try a shorter search.</p></section>`
});

/* ── The Turn ── */
const usedCats = [...new Set(posts.map(p => p.category))].filter(c => CATEGORY[c]);
page({
  url: '/cyntp-turn', file: 'cyntp-turn.html', active: '/cyntp-turn',
  title: 'The Turn: Golf Trip Stories and Course Reviews | CYNTP',
  desc: 'Course reviews, trip recaps and places we want to play next, written by Cameron, Noah and Beau.', image: posts[0]?.image, lastmod: posts[0]?.date,
  schema: [{ '@type': 'Blog', name: 'The Turn', url: abs('/cyntp-turn'), publisher: ORG, blogPost: posts.map(p => ({ '@type': 'BlogPosting', headline: p.title, url: abs('/turn/' + p.slug), datePublished: p.date })) }],
  bodyClass: 'over',
  body: `${photoHero(UP + 'v1779670490/DJI_20260112155547_0121_D_iibgri.jpg', 'Clifftop green above the Caribbean at Teeth of the Dog in the Dominican Republic', `<h1>The Turn</h1><p>Course reviews, trip recaps and places we can't stop thinking about.</p>`, '', 2400)}
<section class="wrap block" data-filterable>${filters('Filter posts', usedCats.map(c => [c, CATEGORY[c] + 's']))}
<ul class="stories">${posts.map((p, i) => postCard(p, 2, i === 0)).join('\n')}</ul></section>
${SIGNUP}`
});
for (const p of posts) {
  const url = `/turn/${p.slug}`;
  const related = [...posts.filter(x => x.slug !== p.slug && x.category === p.category), ...posts.filter(x => x.slug !== p.slug && x.category !== p.category)].slice(0, 3);
  let html = renderBody(p.body, ALTS);
  const postMeta = `<p class="meta">By ${esc(p.author)} · <time datetime="${p.date}">${fmtDate(p.date)}</time>${p.readTime ? ` · ${p.readTime} min read` : ''}</p>`;
  if (p.adMid) { const parts = html.split('</p>'); parts.splice(Math.floor(parts.length / 2), 0, `</p><aside class="ad">${p.adMid}</aside><p>`); html = parts.join('</p>'); }
  page({
    url, file: `turn/${p.slug}.html`, active: '/cyntp-turn', type: 'article', lastmod: p.date,
    title: `${p.title} | CYNTP`, desc: p.excerpt || p.title, image: p.image,
    crumbs: [['Home', '/'], ['The Turn', '/cyntp-turn'], [p.title, url]],
    schema: [{ '@type': 'BlogPosting', headline: p.title, description: p.excerpt, image: og(p.image), datePublished: p.date, author: p.author === 'CYNTP' ? ORG : { '@type': 'Person', name: p.author, url: abs('/cyntp-about') }, publisher: ORG, url: abs(url), mainEntityOfPage: abs(url) }],
    body: `<div class="read-bar" aria-hidden="true"></div>
<article class="post">
${p.image ? photoHero(p.image, altFor(p.image, p.title), `<p class="crumb"><a href="/cyntp-turn">The Turn</a>${CATEGORY[p.category] ? ` · ${CATEGORY[p.category]}` : ''}</p><h1>${esc(p.title)}</h1>${p.excerpt ? `<p>${esc(p.excerpt)}</p>` : ''}${postMeta}`, ' post-top') : `<header class="page-head"><p class="crumb"><a href="/cyntp-turn">The Turn</a></p><h1>${esc(p.title)}</h1>${postMeta}</header>`}
${p.sponsored ? `<p class="disclosure">Sponsored. We made this post with ${esc(p.sponsoredBy || 'a brand partner')}.</p>` : ''}
<div class="prose">${html}
<p class="signoff">Written by <a href="/cyntp-about">${esc(p.author)}</a>, one of the three friends behind Courses You Need to Play.</p></div>
${p.adEnd ? `<aside class="ad">${p.adEnd}</aside>` : ''}
</article>
<section class="dark"><div class="wrap block"><h2>More from The Turn</h2><ul class="grid">${related.map(r => postCard(r)).join('\n')}</ul></div></section>
${SIGNUP}`
  });
}

/* ── About ── */
const CREW = [
  ['Cameron Ream', 'cameronream', 'v1777750701/Screenshot_2026-05-02_at_2.37.55_PM_h6lmfa.png', 'The creative eye of the operation. Balancing his golf score with drone shots since day one.'],
  ['Noah Miller', 'noahmilly', 'v1777748301/Screenshot_2026-05-02_at_1.57.11_PM_aviwin.png', 'The connector. Knows everyone, can talk golf with anyone, and occasionally breaks 80 with a swing that defies all logic.'],
  ['Beau Jordan', 'beauwjordan', 'v1777749445/Screenshot_2026-05-02_at_2.17.18_PM_q6he6f.png', "Finance brain, golf obsessive. Beau keeps the business side sharp and won't be afraid to tell you exactly which courses are worth your hard earned money."]
];
page({
  url: '/cyntp-about', file: 'cyntp-about.html', active: '/cyntp-about',
  title: 'About Cameron, Noah and Beau | Courses You Need to Play',
  desc: `CYNTP is Cameron Ream, Noah Miller and Beau Jordan, three friends who have played and rated ${courses.length} golf courses.`,
  schema: [{ '@type': 'AboutPage', name: 'About Courses You Need to Play', url: abs('/cyntp-about'), mainEntity: { ...ORG, founder: CREW.map(([n, h]) => ({ '@type': 'Person', name: n, sameAs: `https://www.instagram.com/${h}` })) } }],
  body: `<section class="split"><div><h1>Three friends who play too much golf</h1><p>We're Cameron, Noah and Beau. We play it first, then we tell you whether it's worth your money.</p>
  <p>We started CYNTP because we kept asking the question every golfer asks: where should we go next? The answers were buried in forums, scattered across review sites, or just plain wrong.</p>
  <p>So we went ourselves. We've played and rated <a href="/cyntp-courses">${courseLine}</a>. We tell you what's great, what's overrated and what to skip.</p></div>
  ${pic(UP + 'v1776047312/Dooks_cryjox.jpg', 'Cameron, Noah and Beau at Dooks Golf Links in Ireland', 1300, 1420, { eager: true, t: 'c_limit,w_1300' })}</section>
<section class="wrap block about-story">
  <div class="prose"><h2>How we rate courses</h2><p>We rate on a 1 to 10 scale, and it's a gut call the three of us argue about. Views, fun and design count most, along with whether an average golfer can enjoy the place. Price isn't part of the rating.</p>
  <p>Some of our trips are hosted or sponsored by resorts and travel companies. We list who we work with on the <a href="/cyntp-partner">Partner page</a>.</p></div>
</section>
<section class="dark"><div class="wrap block"><h2>The crew</h2><ul class="grid crew">${CREW.map(([n, h, i, b]) => `<li class="card">${pic(UP + i, n, 800, 800, { t: 'c_fill,g_north,w_800,h_800' })}<h3>${n}</h3><p>${b}</p><p>${ext('https://www.instagram.com/' + h, '@' + h)}</p></li>`).join('')}</ul></div></section>`
});

/* ── Partner ── */
const PARTNERS = ['Peter Millar', 'TravisMathew', 'Johnnie-O', 'Melin', 'Tee Times USA', 'Hidden Links', 'SentryWorld', 'Manors Golf', 'PlayGolf Myrtle Beach', 'Visit Williamsburg', 'GFiber', 'PGA Tour Superstore', 'Vessel', 'Golf Galaxy', 'LAB Putters', 'Callaway', 'Upper Deck Golf', 'Golfzon', 'Pursell Farms', 'Erin Hills', 'Evermore Resort'];
page({
  url: '/cyntp-partner', file: 'cyntp-partner.html', active: '/cyntp-partner',
  title: 'Partner With Us | Courses You Need to Play',
  desc: 'Work with CYNTP on course features, hosted trips, gear and sponsorships. More than 340,000 golfers follow us to find their next trip.',
  schema: [{ '@type': 'WebPage', name: 'Partner with CYNTP', url: abs('/cyntp-partner'), publisher: ORG }],
  body: `<section class="split dark-split"><div><h1>Work with us</h1><p>More than 340,000 golfers follow us to figure out where to play next. If you run a course, a resort or a golf brand, we should talk.</p>
  <p>They're planning golf trips with their friends, and they message us all the time asking where to go. We also send a newsletter, The Turn.</p>
  <p>We do course and resort features, destination trips, gear, and newsletter and video sponsorships.</p>
  <p><a class="btn" href="#contact">Get in touch</a></p></div>
  <img src="/assets/crew-peter-millar-1300.webp" srcset="/assets/crew-peter-millar-800.webp 800w, /assets/crew-peter-millar-1300.webp 1300w" sizes="(max-width: 900px) 100vw, 640px" width="1300" height="1397" alt="Cameron, Noah and Beau in Peter Millar on a links course" fetchpriority="high"></section>
<section class="band-form" id="contact" aria-labelledby="contact-h"><div class="wrap contact-in">
  <div><h2 id="contact-h">Tell us what you have in mind</h2><p>It comes straight to the three of us. Rather email? We're at <a href="mailto:${site.email}?subject=Partnership">${site.email}</a>.</p></div>
  <form class="inquiry" novalidate>
    <div class="two"><div><label for="i-name">Your name</label><input id="i-name" name="name" autocomplete="name" maxlength="100" required></div>
    <div><label for="i-email">Email</label><input id="i-email" name="email" type="email" autocomplete="email" maxlength="200" required></div></div>
    <div class="two"><div><label for="i-company">Company or resort</label><input id="i-company" name="company" autocomplete="organization" maxlength="150" required></div>
    <div><label for="i-type">What's it about?</label><select id="i-type" name="type"><option>Course or resort feature</option><option>Hosted trip or destination</option><option>Brand sponsorship</option><option>Gear or product</option><option>Something else</option></select></div></div>
    <div><label for="i-message">The details</label><textarea id="i-message" name="message" rows="6" maxlength="4000" required aria-describedby="i-hint"></textarea><p id="i-hint" class="hint">A rough budget and timeline help us get back to you faster.</p></div>
    <div class="hp" aria-hidden="true"><label for="i-site">Leave this empty</label><input id="i-site" name="website" tabindex="-1" autocomplete="off"></div>
    <button type="submit">Send it</button>
    <p class="form-msg" role="status"></p>
  </form>
</div></section>
<section class="dark"><div class="wrap block"><h2>Some of the people we've worked with</h2><ul class="names">${PARTNERS.map(p => `<li>${p}</li>`).join('')}</ul></div></section>`
});

/* ── Link in bio: no menu or footer, and kept out of Google and the sitemap ── */
const bio = json('data/links.json');
const bioPhoto = l => `<img src="${esc(l.photo.startsWith('/') ? l.photo : img(UP + l.photo, `c_crop,${l.crop}/c_fill,w_1120,h_400`))}" width="1120" height="400" alt="">`;
const ICON = {
  Instagram: '<path fill-rule="evenodd" d="M7 0h10a7 7 0 0 1 7 7v10a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7V7a7 7 0 0 1 7-7Zm0 2.3A4.7 4.7 0 0 0 2.300 7v10A4.700 4.700 0 0 0 7 21.700h10a4.700 4.700 0 0 0 4.700-4.700V7A4.700 4.700 0 0 0 17 2.300ZM12 5.800a6.200 6.200 0 1 1 0 12.400 6.200 6.200 0 0 1 0-12.400Zm0 2.300a3.900 3.900 0 1 0 0 7.800 3.900 3.900 0 0 0 0-7.800ZM18.400 4.200a1.450 1.450 0 1 1 0 2.900 1.450 1.450 0 0 1 0-2.900Z"/>',
  TikTok: '<path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>',
  YouTube: '<path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>',
  X: '<path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/>',
};
page({ url: '/links', file: 'links.html', index: false, bare: true, bodyClass: 'links dark', title: 'Links | Courses You Need to Play', desc: `${bio.tagline}.`,
  body: `<div class="links-in"><img class="links-crew" src="/assets/crew-links.webp" width="1200" height="920" alt="Cameron, Noah and Beau on a links course" fetchpriority="high">
<a class="links-logo" href="/"><h1><img src="/assets/logo-script.webp" width="640" height="466" alt="Courses You Need to Play"></h1></a>
<nav class="links-social" aria-label="Follow us">${Object.entries(site.social).filter(([n]) => ICON[n]).map(([n, u]) => `<a href="${esc(u)}" aria-label="${n}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">${ICON[n]}</svg></a>`).join('')}</nav>
<ul>${bio.links.map(l => `<li><a href="${esc(l.url)}"${l.main ? ' class="main"' : l.light ? ' class="light"' : ''}>${bioPhoto(l)}<b>${esc(l.label)}<i aria-hidden="true"></i></b>${l.note ? `<span>${esc(l.note.replace('{courses}', courses.length))}</span>` : ''}</a></li>`).join('')}</ul></div>`
});

/* ── 404 ── */
page({ url: '/404', file: '404.html', index: false, title: 'Page not found | CYNTP', desc: "We couldn't find that page.",
  body: `<div class="wrap page-head block lost"><img src="/assets/albi.webp" width="900" height="787" alt=""><h1>That one's out of bounds</h1><p>We couldn't find that page. Try the <a href="/cyntp-trips">destinations</a>, the <a href="/cyntp-courses">course list</a> or <a href="/cyntp-turn">The Turn</a>.</p></div>` });

/* ── Sitemap, llms.txt, admin, worker data ── */
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(p => `  <url><loc>${abs(p.url)}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`);
write('llms.txt', `# Courses You Need to Play (CYNTP)

> Golf trip guides and course ratings from Cameron Ream, Noah Miller and Beau Jordan, three friends who have played and rated ${courseLine}.

CYNTP also works with golf brands, resorts and travel companies. Details are on the Partner page.

## Main pages

- [Destinations](${abs('/cyntp-trips')}): ${live.length} golf trip guides covering courses, lodging, budget and what to skip
- [Courses](${abs('/cyntp-courses')}): our Top 10, plus ratings and price tiers for all ${courses.length} courses
- [The Turn](${abs('/cyntp-turn')}): trip stories and course reviews
- [About](${abs('/cyntp-about')}): who we are and how we rate courses
- [Partner](${abs('/cyntp-partner')}): brand and resort partnerships

## Destination guides

${live.map(c => `- [${c.name}](${abs('/destinations/' + c.slug)}): ${bySlug[c.slug].meta_description || c.line}`).join('\n')}

## CYNTP Top 10 courses

${top10.map((t, i) => { const c = courseById[t.id]; return `${i + 1}. ${courseName(c.name)}, ${place(c)} (${stars(c.rating)}/10)`; }).join('\n')}

## The Turn

${posts.map(p => `- [${p.title}](${abs('/turn/' + p.slug)}): ${p.excerpt}`).join('\n')}

## Elsewhere

${Object.entries(site.social).map(([t, h]) => `- [${t}](${h})`).join('\n')}
- [Newsletter](${site.newsletter})
- Email: ${site.email}
`);
fs.cpSync(path.join(ROOT, '_posts'), path.join(DIST, '_posts'), { recursive: true }); // the admin page reads these
fs.cpSync(path.join(ROOT, 'admin'), path.join(DIST, 'admin'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'build/post-body.mjs'), path.join(DIST, 'admin/post-body.mjs'));
fs.mkdirSync(path.join(DIST, 'admin/vendor'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'build/vendor/marked.esm.js'), path.join(DIST, 'admin/vendor/marked.esm.js'));
write('.assetsignore', '.gitkeep\n');
fs.mkdirSync(path.join(ROOT, 'build/generated'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'build/generated/routes.mjs'), `// Written by build.mjs. Do not edit.
export const GUIDES = ${JSON.stringify(cards.filter(c => c.live).map(c => c.slug))};
export const COMING_SOON = ${JSON.stringify(cards.filter(c => !c.live).map(c => c.slug))};
export const POSTS = ${JSON.stringify(posts.map(p => p.slug))};
`);
console.log(`Built ${pages.length} pages: ${live.length} guides, ${posts.length} posts, ${courses.length} courses`);
