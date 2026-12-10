/* Zentra site behaviour. The few settings that are not baked into the pages live here. */
const CONFIG = {
  // Where the forms and the email links send people.
  email: 'arman.u@hotmail.com',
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

  // Copying text: the clipboard API first, then the old selection trick for browsers that refuse it.
  const copyText = async text => {
    try { await navigator.clipboard.writeText(text); return true; } catch (err) {
      try {
        const t = document.createElement('textarea');
        t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
        document.body.appendChild(t); t.select(); const done = document.execCommand('copy'); t.remove();
        return done;
      } catch (err2) { return false; }
    }
  };
  const wireCopy = (b, getText) => {
    b.addEventListener('click', async () => {
      const done = await copyText(getText());
      const old = b.textContent;
      b.textContent = done ? 'Copied' : 'Select and copy';
      setTimeout(() => { b.textContent = old; }, 1600);
    });
  };

  // Forms: footer, enquiry and referral. Nothing is sent from this page. Each form writes an email
  // and opens it in the visitor's own email app, addressed to CONFIG.email, for them to send.
  const FIELDS = [['name', 'Name'], ['email', 'Email'], ['company', 'Company'], ['services', 'Interested in'],
                  ['referred_company', 'Company introduced'], ['referred_contact', 'Person to speak to']];
  const SUBJECTS = { footer: 'New project', enquiry: 'Project enquiry', referral: 'Introduction' };
  $$('form[data-form]').forEach(form => {
    const note = $('.form-note', form);
    const kind = form.getAttribute('data-form');
    const say = (text, state) => { if (note) { note.textContent = text; note.dataset.state = state; } };
    form.addEventListener('submit', e => {
      e.preventDefault();
      const data = new FormData(form);
      const val = k => data.getAll(k).map(v => String(v).trim()).filter(Boolean).join(', ');
      const nameEl = form.elements.name, emailEl = form.elements.email;
      const okName = val('name').length > 1;
      const okEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val('email'));
      if (nameEl) nameEl.setAttribute('aria-invalid', String(!okName));
      if (emailEl) emailEl.setAttribute('aria-invalid', String(!okEmail));
      if (!okName || !okEmail) {
        say('Add your name and a valid email address.', 'err');
        (okName ? emailEl : nameEl).focus();
        return;
      }
      const lines = FIELDS.filter(f => val(f[0])).map(f => f[1] + ': ' + val(f[0]));
      const message = val('message');
      const text = msg => lines.join('\n') + (msg ? '\n\n' + msg : '') + '\n';
      const body = text(message);
      const subject = (SUBJECTS[kind] || 'Enquiry') + ' from ' + val('name') + (val('company') ? ', ' + val('company') : '');
      const enc = t => encodeURIComponent(t.replace(/\r?\n/g, '\r\n'));
      const address = msg => 'mailto:' + CONFIG.email + '?subject=' + enc(subject) + '&body=' + enc(text(msg));
      // Some email apps refuse very long links, so a long note is shortened in the link. The copy below keeps all of it.
      let href = address(message), cut = message;
      while (href.length > 1900 && cut.length) {
        cut = cut.slice(0, Math.max(0, cut.length - 80));
        href = address(cut + '\n\n(The note was shortened to fit. Add the rest here.)');
      }
      const link = document.createElement('a');
      link.href = href;
      link.hidden = true;
      document.body.appendChild(link); link.click(); link.remove();
      if (!note) return;
      // The page cannot tell whether an email app opened, so it says what should happen and offers a way out.
      note.textContent = 'Your email app should open with this note ready. Press send there. Nothing opened? ';
      note.dataset.state = 'ok';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'copy mono'; b.textContent = 'Copy the note';
      wireCopy(b, () => 'To: ' + CONFIG.email + '\nSubject: ' + subject + '\n\n' + body);
      note.appendChild(b);
      note.appendChild(document.createTextNode(' and send it to ' + CONFIG.email + '.'));
    });
  });

  // Copy buttons (the email address)
  $$('[data-copy]').forEach(b => wireCopy(b, () => b.getAttribute('data-copy')));

  $$('[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });

  // Vercel Web Analytics: no cookies. Loads on the live site only, never in previews.
  if (live && CONFIG.analytics && CONFIG.analyticsSrc) {
    window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
    const s = document.createElement('script');
    s.defer = true; s.src = CONFIG.analyticsSrc;
    document.head.appendChild(s);
  }
})();
