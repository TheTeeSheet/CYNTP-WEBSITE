// Turns a Turn post's markdown into HTML. Shared by the build and the admin preview.
import { marked } from './vendor/marked.esm.js';

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// "www.site.com/x" or "bit.ly/x" typed without https:// would otherwise become a broken link on our own domain.
export function fixUrl(u) {
  u = String(u || '').trim();
  if (/^(https?:|mailto:|tel:|\/|#)/i.test(u)) return u;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]|$)/i.test(u) ? 'https://' + u : u;
}

// Cloudinary resize + compression. Strips any transformation already in the URL first.
// Local paths such as /assets/photo.webp pass through unchanged.
export function img(url, t = 'c_limit,w_1200') {
  if (!url || !url.includes('/upload/')) return url;
  const [base, rest] = url.split('/upload/');
  const segs = rest.split('/');
  let i = segs.findIndex(s => /^v\d+$/.test(s));
  if (i < 0) i = segs.findIndex((s, n) => n === segs.length - 1 || !/(^|,)[a-z]{1,3}_[^/]+/.test(s));
  return `${base}/upload/${/f_/.test(t) ? '' : 'f_auto,'}${/q_/.test(t) ? '' : 'q_auto,'}${t}/${segs.slice(i).join('/')}`;
}

const external = h => /^https?:/.test(h) && !/^https?:\/\/(www\.)?coursesyouneedtoplay\.com/.test(h);
const attrs = s => Object.fromEntries([...s.matchAll(/(\w+)="([^"]*)"/g)].map(m => [m[1], m[2]]));

const renderer = new marked.Renderer();
renderer.link = (href, title, text) => {
  const h = fixUrl(href);
  return `<a href="${esc(h.replace(/&amp;/g, '&'))}"${external(h) ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`;
};
const plain = s => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export const imageId = url => decodeURIComponent(String(url || '').split('/').pop()).replace(/\.\w+$/, '');
let alts = {};
renderer.image = (href, title, text) =>
  `<img src="${esc(img(href, 'c_limit,w_1200'))}" alt="${esc(alts[imageId(href)] || plain(text))}" loading="lazy" decoding="async">`;

export function renderBody(body, altText = {}) {
  alts = altText;
  const md = String(body || '')
    .replace(/\[social((?:\s+\w+="[^"]*")*)\]/g, (_, a) => {
      const { url, caption, platform } = attrs(a);
      const where = { ig: 'Instagram', tt: 'TikTok', yt: 'YouTube' }[platform || 'ig'] || 'Instagram';
      return url ? `\n\n<p class="post-link"><a href="${esc(fixUrl(url))}" target="_blank" rel="noopener">${esc(caption || 'See our post')}</a> on ${where}</p>\n\n` : '';
    })
    .replace(/\[(book-trip|shop-gear)((?:\s+\w+="[^"]*")*)\]/g, (_, type, a) => {
      const { url, title, cta } = attrs(a);
      const gear = type === 'shop-gear';
      return `\n\n<p class="post-link"><strong>${esc(title || (gear ? 'Gear we use' : 'Book this trip'))}</strong> <a href="${esc(fixUrl(url || 'https://teetimesusa.com'))}" target="_blank" rel="noopener sponsored">${esc((cta || (gear ? 'Shop now' : 'See details')).replace(/\s*→\s*$/, ''))}</a></p>\n\n`;
    });
  return marked.parse(md, { renderer, gfm: true });
}
