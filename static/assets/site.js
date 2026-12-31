(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const btn = $('.menu-btn');
  btn?.addEventListener('click', () => {
    const open = document.body.classList.toggle('menu-open');
    btn.setAttribute('aria-expanded', open);
    btn.textContent = open ? 'Close' : 'Menu';
  });

  // Homepage video: only on bigger screens, never on data saver or reduced motion.
  const v = $('.hero video');
  if (v && matchMedia('(min-width: 800px) and (prefers-reduced-motion: no-preference)').matches && !navigator.connection?.saveData) {
    addEventListener('load', () => { v.src = v.canPlayType('video/webm; codecs="vp9"') ? v.dataset.webm : v.dataset.src; v.onerror = () => { v.onerror = null; v.src = v.dataset.src; v.play().catch(() => {}); }; v.oncanplay = () => v.classList.add('on'); v.play().catch(() => {}); });
  }

  // Gold reading bar on Turn articles
  const bar = $('.read-bar'), art = $('.post .prose');
  if (bar && art) {
    const set = () => { const r = art.getBoundingClientRect(); bar.style.transform = `scaleX(${Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight)))})`; };
    addEventListener('scroll', set, { passive: true }); set();
  }

  // Card filters
  $$('[data-filterable]').forEach(sec => {
    const btns = $$('[data-filter]', sec);
    const apply = f => {
      if (!btns.some(b => b.dataset.filter === f)) f = 'all';
      btns.forEach(b => b.setAttribute('aria-pressed', b.dataset.filter === f));
      $$('.card', sec).forEach(c => { c.hidden = f !== 'all' && c.dataset.type !== f; });
    };
    btns.forEach(b => b.addEventListener('click', () => apply(b.dataset.filter)));
    const q = new URLSearchParams(location.search).get('filter');
    if (q) apply(q === 'stayplay' ? 'resort' : q);
  });

  // Course search
  const list = $('#course-list');
  if (list) {
    const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '');
    const rows = $$('li', list).map(li => ({ li, text: norm(li.textContent + ' ' + li.closest('section').dataset.state) }));
    const q = $('#q'), st = $('#state');
    const run = () => {
      const words = norm(q.value).split(/\s+/).filter(Boolean);
      let n = 0;
      rows.forEach(({ li, text }) => {
        const ok = (!st.value || li.closest('section').dataset.state === st.value) && words.every(w => text.includes(w));
        li.hidden = !ok; n += ok;
      });
      $$('section', list).forEach(s => { s.hidden = !$('li:not([hidden])', s); });
      $('.count').textContent = n === 1 ? '1 course' : `${n} courses`;
      $('#no-match').hidden = n > 0;
    };
    q.addEventListener('input', run); st.addEventListener('change', run);
    if (q.value || st.value) run();
  }

  // Cloudflare Turnstile, loaded only when a signup form is close to the screen
  let turnstileScript;
  const loadTurnstile = () => turnstileScript ||= new Promise((ok, no) => {
    window.onTurnstile = ok;
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstile';
    s.onerror = () => { turnstileScript = null; no(new Error('Turnstile did not load')); };
    document.head.append(s);
  });

  // Newsletter signup
  $$('.signup-form').forEach(f => {
    const input = $('input[type=email]', f), b = $('button', f), msg = $('.form-msg', f), box = $('.bot-check', f);
    let widget;
    const check = () => loadTurnstile().then(() => {
      widget ??= turnstile.render(box, {
        sitekey: box.dataset.sitekey, appearance: 'interaction-only', theme: 'light', size: f.clientWidth < 300 ? 'compact' : 'normal', 'response-field': false,
        'before-interactive-callback': () => box.classList.add('ask'),
        'after-interactive-callback': () => box.classList.remove('ask'),
      });
    });
    // Usually ready before anyone hits the button. Allow 15 seconds, or 2 minutes if there's a box to tick.
    const token = async () => {
      await Promise.race([check(), new Promise((_, no) => setTimeout(no, 15000))]);
      for (let t = 0; t < (box.classList.contains('ask') ? 120000 : 15000); t += 200) {
        const r = turnstile.getResponse(widget);
        if (r) return r;
        if (box.classList.contains('ask')) msg.textContent = "Tick the box and we'll finish signing you up.";
        await new Promise(ok => setTimeout(ok, 200));
      }
      throw new Error('No Turnstile token');
    };
    const early = () => check().catch(() => {});
    if ('IntersectionObserver' in window) new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { o.disconnect(); early(); } }, { rootMargin: '400px' }).observe(f);
    f.addEventListener('focusin', early, { once: true });

    f.addEventListener('submit', async e => {
      e.preventDefault();
      if (b.disabled) return;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.value.trim())) { msg.textContent = 'Check that email address and try again.'; input.focus(); return; }
      b.disabled = true; msg.textContent = '';
      try {
        const body = { email: input.value.trim(), referral_note: $('.hp input', f).value, token: await token(), page: location.pathname };
        const r = await fetch('/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!r.ok) throw 0;
        $('.field', f).hidden = true; $('label', f).hidden = true; box.hidden = true;
        msg.textContent = "You're in. Check your inbox.";
        if (window.gtag) gtag('event', 'newsletter_signup');
      } catch {
        b.disabled = false;
        if (widget !== undefined) turnstile.reset(widget); // each token works once
        msg.innerHTML = `That didn't go through. <a href="${f.dataset.fallback}">Sign up here instead</a>.`;
      }
    });
  });

  // Partner form
  $$('.inquiry').forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const b = $('button', f), msg = $('.form-msg', f);
    const bad = $$('[required]', f).filter(x => !x.value.trim() || (x.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.value.trim())));
    $$('[required]', f).forEach(x => x.setAttribute('aria-invalid', bad.includes(x)));
    if (bad.length) { msg.textContent = bad[0].type === 'email' && bad[0].value.trim() ? 'Check that email address and try again.' : 'Fill in the highlighted boxes and try again.'; bad[0].focus(); return; }
    b.disabled = true; b.textContent = 'Sending'; msg.textContent = '';
    try {
      const r = await fetch('/api/inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(f))) });
      if (!r.ok) throw 0;
      $$('.inquiry > :not(.form-msg)').forEach(x => { x.hidden = true; });
      msg.className = 'form-msg sent'; msg.textContent = "Got it. We'll get back to you by email.";
      if (window.gtag) gtag('event', 'generate_lead');
    } catch {
      b.disabled = false; b.textContent = 'Send it';
      msg.innerHTML = 'That didn\'t send. Your message is still here, so try again, or email us at <a href="mailto:coursesyouneedtoplay@gmail.com">coursesyouneedtoplay@gmail.com</a>.';
    }
  }));

  // Photo viewer
  const groups = $$('[data-gallery]');
  if (groups.length && window.HTMLDialogElement) {
    const d = document.createElement('dialog');
    d.className = 'viewer';
    d.setAttribute('aria-label', 'Photo viewer');
    d.innerHTML = '<img alt=""><div><button type="button" data-d="-1">Previous</button><button type="button" data-d="1">Next</button><button type="button" data-x>Close</button></div>';
    document.body.append(d);
    let set = [], i = 0;
    const show = n => { i = (n + set.length) % set.length; const im = $('img', d); im.src = set[i].href; im.alt = $('img', set[i]).alt; };
    groups.forEach(g => { const links = $$('a', g); links.forEach((a, n) => a.addEventListener('click', e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); set = links; show(n); d.showModal(); })); });
    d.addEventListener('click', e => { const s = e.target.dataset?.d; if (s) show(i + +s); else if (e.target === d || 'x' in (e.target.dataset || {})) d.close(); });
    d.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') show(i - 1); if (e.key === 'ArrowRight') show(i + 1); });
  }
})();

/* Link in bio page: count which button gets tapped */
document.querySelectorAll('.links li a, .links-social a').forEach(a => a.addEventListener('click', () => {
  if (window.gtag) gtag('event', 'bio_link_click', { link_text: a.getAttribute('aria-label') || a.querySelector('b').textContent, link_url: a.href, transport_type: 'beacon' });
}));
