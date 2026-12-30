(() => {
  const $ = selector => document.querySelector(selector);
  const icon = id => `<svg class="icon" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const menu = $('#menu');
  function toggleMenu(open) {
    $('#navigation').classList.toggle('open', open);
    menu.setAttribute('aria-expanded', String(open));
  }
  document.addEventListener('click', e => toggleMenu(menu.contains(e.target) && menu.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      toggleMenu(false);
      menu.focus();
    }
  });

  // Two fans of fine curves frame the console without covering its controls.
  function waves() {
    let paths = '';
    for (let i = 0; i < 44; i++) {
      const t = i / 43;
      paths += `<path d="M-10 ${108 + t * 268} C200 ${118 - 65*t} 255 ${482 - 230*t} 720 398 S1200 ${60 + 430*t} 1450 ${134 + t * 208}"/>`;
    }
    $('#waves').innerHTML = `<defs>
      <linearGradient id="wave"><stop stop-color="currentColor" stop-opacity=".42"/>
        <stop offset=".35" stop-color="currentColor" stop-opacity="0"/>
        <stop offset=".65" stop-color="currentColor" stop-opacity="0"/>
        <stop offset="1" stop-color="currentColor" stop-opacity=".45"/></linearGradient>
      </defs><g fill="none" stroke="url(#wave)" stroke-width=".8">${paths}</g>`;
  }
  waves();

  const preview = $('#preview');
  const screens = $('#screens');
  const expand = $('#expand');
  const pause = $('#pause');
  const hint = $('#preview-hint');
  const tabs = document.querySelectorAll('[data-role]');
  const pages = window.UFIDevicePages;
  if (!pages) {
    screens.textContent = '尚未生成演示资源，请在 source 运行 node scripts/pages_preview.cjs。';
    return;
  }
  let app, role, paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function playback() {
    pause.innerHTML = paused ? icon('play') : '<svg class="icon" viewBox="0 0 24 24"><path d="M8 5v14M16 5v14" stroke-width="3"/></svg>';
    pause.title = paused ? '继续流量模拟' : '暂停流量模拟';
    pause.setAttribute('aria-label', pause.title);
  }
  function toggleZoom(on) {
    preview.classList.toggle('expanded', on);
    expand.setAttribute('aria-pressed', String(on));
    expand.title = on ? '退出放大' : '放大体验';
    expand.setAttribute('aria-label', expand.title);
    for (const el of document.querySelectorAll('.site-header, .skip, .hero, .section, .caption, footer.wrap')) el.inert = on;
    expand.focus({preventScroll:true});
  }
  function escape(e) {
    if (e.key === 'Escape' && preview.classList.contains('expanded') && !e.target.ownerDocument?.querySelector('dialog[open]')) toggleZoom(false);
  }
  document.addEventListener('keydown', escape);
  expand.onclick = () => toggleZoom(!preview.classList.contains('expanded'));
  pause.onclick = () => { paused = !paused; playback(); };
  playback();

  function show(next, section) {
    // Keep the actual admin app mounted so tabs, edits and dialogs survive a role switch.
    role = next;
    const admin = next === 'admin';
    tabs.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.role === role)));
    const previous = $('#guest-screen');
    if (previous) previous.remove();
    const frame = admin ? $('#admin-screen') : document.createElement('iframe');
    $('#admin-screen').hidden = !admin;
    if (admin) {
      const doc = frame.contentDocument;
      if (section) doc.querySelector('[data-nav="'+section+'"]')?.click();
      else if (!doc.querySelector('[data-nav="system"].active, [data-nav="designer"].active, dialog[open]')) {
        doc.querySelector('[data-action="refresh"]')?.click();
      }
    } else {
      app.connect(role);
      frame.id = 'guest-screen';
      frame.dataset.device = role;
      frame.title = role === 'phone' ? '访客门户' : '学习平板';
      frame.srcdoc = pages.portal;
      screens.append(frame);
    }
    hint.textContent = admin ? '浏览器模拟' : next === 'phone' ? 'guest / wifi2026' : '学习平板 · 守护演示';
    if (admin && frame.contentDocument?.querySelector('#login')) hint.textContent = '演示管理员 · 重置后可自动登录';
  }
  function reset() {
    app = createPreviewAPI(pages.version);
    const frame = document.createElement('iframe');
    frame.id = 'admin-screen';
    frame.title = 'UFI-Gate 管理后台';
    frame.srcdoc = pages.admin;
    screens.replaceChildren(frame);
    show('admin');
  }
  $('#reset').onclick = reset;
  tabs.forEach(button => button.onclick = () => show(button.dataset.role));
  document.querySelectorAll('[data-scene]').forEach(link => {
    link.onclick = () => {
      if (link.dataset.scene === 'portal') show('phone');
      else if (link.dataset.scene === 'guard') show('tablet');
      else show('admin','devices');
    };
  });
  window.UFIPreview = {
    request: (...args) => app.request(...args),
    show, escape,
    loggedOut: () => { hint.textContent = 'admin / Admin1234'; },
    loggedIn: () => { hint.textContent = '浏览器模拟'; },
    theme: () => document.documentElement.dataset.theme || 'system'
  };
  reset();
  setInterval(() => {
    const bounds = screens.getBoundingClientRect();
    if (!paused && !document.hidden && bounds.top < innerHeight && bounds.bottom > 0) app.sample();
  }, 5000);
})();
