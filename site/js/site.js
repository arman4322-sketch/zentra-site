/* Zentra site behaviour. The few settings that are not baked into the pages live here. */
const CONFIG = {
  email: 'arman.u@hotmail.com',
  // Paste the URL your form service gives you, e.g. 'https://formspree.io/f/abcdwxyz'.
  // While this is empty the forms send nothing and say so.
  formEndpoint: '',
  // Only for services that want a key inside the form (Web3Forms). Leave empty for Formspree.
  formAccessKey: '',
  // Vercel Web Analytics. Also switch it on in the Vercel dashboard (Analytics, then Enable).
  analytics: true,
  analyticsSrc: '/_vercel/insights/script.js',
  // Matches "cleanUrls" in vercel.json. Set to false on a host that needs .html in links.
  cleanUrls: true
};

(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const host = location.hostname;
  // "Live" means the real site: the domain written into the pages, or a Vercel deployment.
  // Anywhere else (a local file, localhost, a private preview) analytics and link rewriting stay off.
  let prod = '';
  try { prod = new URL(($('meta[property="og:url"]') || {}).content).hostname; } catch (err) { prod = ''; }
  const live = /^https?:$/.test(location.protocol) && !!prod && (host === prod || host === 'www.' + prod || /\.vercel\.app$/.test(host));
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Clean URLs on the live site: /contact instead of /contact.html
  if (live && CONFIG.cleanUrls) {
    $$('a[href]').forEach(a => {
      const h = a.getAttribute('href');
      if (!h || /^(#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(h) || !/\.html($|[#?])/.test(h)) return;
      let out = h.replace(/(^|\/)index\.html(?=$|[#?])/, '$1').replace(/\.html(?=$|[#?])/, '');
      if (out === '' || out[0] === '#' || out[0] === '?') out = './' + out;
      a.setAttribute('href', out);
    });
  }

  // Phone menu
  const btn = $('[data-menu]');
  const panel = $('[data-menu-panel]');
  if (btn && panel) {
    const label = $('[data-menu-label]', btn);
    const set = open => {
      panel.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
      document.documentElement.classList.toggle('menu-open', open);
      if (label) label.textContent = open ? 'Close' : 'Menu';
    };
    btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
    panel.addEventListener('click', e => { if (e.target.closest('a')) set(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') { set(false); btn.focus(); } });
    window.addEventListener('resize', () => { if (window.innerWidth > 860) set(false); });
  }

  // Reveal: only elements below the first screen animate, and only once
  if (!reduce && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.01 });
    const vh = window.innerHeight || 800;
    $$('.reveal').forEach(el => {
      if (el.getBoundingClientRect().top > vh) io.observe(el);
    });
  }

  // Quotes scroller: buttons, arrow keys and a live counter
  $$('[data-quotes]').forEach(wrap => {
    const track = $('.quotes', wrap);
    const prev = $('[data-prev]', wrap);
    const next = $('[data-next]', wrap);
    const count = $('[data-count]', wrap);
    if (!track) return;
    const items = $$('.quote', track);
    const pad = n => String(n).padStart(2, '0');
    const step = () => (items[0] ? items[0].getBoundingClientRect().width : track.clientWidth);
    const index = () => Math.round(track.scrollLeft / Math.max(1, step()));
    const update = () => {
      const i = index();
      const max = Math.max(0, Math.round((track.scrollWidth - track.clientWidth) / Math.max(1, step())));
      if (count) count.textContent = pad(Math.min(i, items.length - 1) + 1) + ' / ' + pad(items.length);
      if (prev) prev.disabled = i <= 0;
      if (next) next.disabled = i >= max;
    };
    const go = d => track.scrollTo({ left: (index() + d) * step(), behavior: reduce ? 'auto' : 'smooth' });
    if (prev) prev.addEventListener('click', () => go(-1));
    if (next) next.addEventListener('click', () => go(1));
    track.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    });
    let t; track.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(update, 60); }, { passive: true });
    window.addEventListener('resize', update);
    update();
  });

  // Phone screens on case pages: arrow keys move the sideways scroller on small screens
  $$('.phone-row').forEach(row => {
    row.addEventListener('keydown', e => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      if (row.scrollWidth <= row.clientWidth) return;
      e.preventDefault();
      row.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * row.clientWidth * 0.74, behavior: reduce ? 'auto' : 'smooth' });
    });
  });

  // Forms: footer, enquiry and referral. Nothing is sent until CONFIG.formEndpoint is set.
  $$('form[data-form]').forEach(form => {
    const note = $('.form-note', form);
    const say = (text, state) => { if (note) { note.textContent = text; note.dataset.state = state; } };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const data = new FormData(form);
      if (data.get('_gotcha')) return;
      const nameEl = form.elements.name, emailEl = form.elements.email;
      const okName = String(data.get('name') || '').trim().length > 1;
      const okEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(data.get('email') || '').trim());
      if (nameEl) nameEl.setAttribute('aria-invalid', String(!okName));
      if (emailEl) emailEl.setAttribute('aria-invalid', String(!okEmail));
      if (!okName || !okEmail) {
        say('Add your name and a valid email address.', 'err');
        (okName ? emailEl : nameEl).focus();
        return;
      }
      if (!CONFIG.formEndpoint) {
        say('This form is not connected yet. For now, write to ' + CONFIG.email + '.', 'err');
        return;
      }
      const button = $('button[type="submit"]', form);
      if (button) button.disabled = true;
      say('Sending.', 'ok');
      try {
        data.delete('_gotcha');
        if (CONFIG.formAccessKey) data.append('access_key', CONFIG.formAccessKey);
        data.append('page', location.pathname);
        const res = await fetch(CONFIG.formEndpoint, { method: 'POST', body: data, headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(String(res.status));
        form.reset();
        say('Thank you. Your message is in and we will reply by email.', 'ok');
      } catch (err) {
        say('That did not send. Please write to ' + CONFIG.email + ' instead.', 'err');
      } finally {
        if (button) button.disabled = false;
      }
    });
  });

  // Copy buttons (the email address)
  $$('[data-copy]').forEach(b => {
    b.addEventListener('click', async () => {
      const text = b.getAttribute('data-copy');
      let done = false;
      try { await navigator.clipboard.writeText(text); done = true; } catch (err) {
        try {
          const t = document.createElement('textarea');
          t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
          document.body.appendChild(t); t.select(); done = document.execCommand('copy'); t.remove();
        } catch (err2) { done = false; }
      }
      const old = b.textContent;
      b.textContent = done ? 'Copied' : 'Select and copy';
      setTimeout(() => { b.textContent = old; }, 1600);
    });
  });

  $$('[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });

  // Vercel Web Analytics: no cookies. Loads on the live site only, never in previews.
  if (live && CONFIG.analytics && CONFIG.analyticsSrc) {
    window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
    const s = document.createElement('script');
    s.defer = true; s.src = CONFIG.analyticsSrc;
    document.head.appendChild(s);
  }
})();
