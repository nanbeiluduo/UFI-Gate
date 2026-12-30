// Only the two embedded device documents load this adapter. All requests stay in memory.
(() => {
  'use strict';
  const preview = parent.UFIPreview;
  const device = frameElement.dataset.device;
  const prefs = new Map([['ufi-theme', preview.theme()], ['ufi-guest-theme', preview.theme()]]);
  Object.defineProperty(window, 'localStorage', { value: {
    getItem: key => prefs.get(key) ?? null,
    setItem: (key, value) => prefs.set(key, String(value)),
    removeItem: key => prefs.delete(key)
  } });
  window.fetch = async (url, options = {}) => {
    try {
      if (options.body && typeof options.body !== 'string') throw Error('文件导入请在设备上操作，演示不会上传文件。');
      const body = options.body ? JSON.parse(options.body) : null;
      const data = preview.request(device, url, body);
      if (url === '/admin-api/logout' || url === '/admin-api/password') preview.loggedOut();
      if (url === '/admin-api/login') preview.loggedIn();
      if (url === '/admin-api/config' && body) {
        requestAnimationFrame(() => {
          for (const id of ['brand-logo', 'site-icon']) {
            const el = document.getElementById(id);
            if (el) el[id === 'site-icon' ? 'href' : 'src'] = body.SiteLogo || 'assets/gate.png';
          }
        });
      }
      return Response.json(data ?? {});
    } catch (error) {
      return Response.json({ error: error.message }, { status: 400 });
    }
  };
  document.addEventListener('keydown', preview.escape);
  document.addEventListener('click', e => {
    const button = e.target.closest('a,button');
    if (!button) return;
    let action;
    if (button.id === 'admin-login' || button.id === 'done') action = () => preview.show('admin');
    if (button.dataset.action === 'show-portal') action = () => preview.show('phone');
    if (button.id === 'admin-forgot-password' || button.getAttribute('href') === '/admin-api/guard/template') {
      action = () => {
        document.getElementById('toast').textContent = '此操作请在设备端完成。';
        document.getElementById('toast').hidden = false;
        setTimeout(() => { document.getElementById('toast').hidden = true; }, 3000);
      };
    }
    if (action) { e.preventDefault(); e.stopImmediatePropagation(); action(); }
  }, true);
  window.addEventListener('message', event => {
    if (event.source !== parent || event.data?.type !== 'ufi-theme') return;
    const names = { light:'浅色', dark:'深色', auto:'跟随系统' };
    const name = names[event.data.theme];
    if (name) document.querySelector('.theme-modes [aria-label="'+name+'"],.guest-modes [aria-label="'+name+'"]')?.click();
  });
})();
