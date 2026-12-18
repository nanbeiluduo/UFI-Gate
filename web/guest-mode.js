// Keep the captive portal independent of the admin UI and its saved settings.
(() => {
  'use strict';
  const key = 'ufi-guest-theme';
  const modes = [
    ['system', '跟随系统', 'M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM12 18v3M8 21h8'],
    ['light', '浅色', 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5'],
    ['dark', '深色', 'M20.8 13.3A9 9 0 0 1 10.7 3.2a9 9 0 1 0 10.1 10.1Z']
  ];
  const system = window.matchMedia?.('(prefers-color-scheme: dark)');
  const buttons = new Map();
  let mode = 'system';
  function apply() {
    const dark = mode === 'dark' || (mode === 'system' && system?.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    buttons.forEach((button, value) => button.setAttribute('aria-pressed', String(mode === value)));
  }
  function restore() {
    try {
      const saved = localStorage.getItem(key);
      mode = modes.some(([value]) => value === saved) ? saved : 'system';
    } catch { /* Some captive browsers block storage. Keep the in-page choice. */ }
    apply();
  }
  restore();
  if (system?.addEventListener) system.addEventListener('change', apply);
  else system?.addListener?.(apply);
  window.addEventListener('storage', e => { if (e.key === key || e.key === null) restore(); });
  window.addEventListener('pageshow', e => { if (e.persisted) restore(); });
  document.addEventListener('DOMContentLoaded', () => {
    const group = document.querySelector('.guest-modes');
    if (!group) return;
    for (const [value, label, path] of modes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = label;
      button.setAttribute('aria-label', label);
      button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
      button.addEventListener('click', () => {
        mode = value;
        apply();
        try { localStorage.setItem(key, value); } catch { /* Session-only mode. */ }
      });
      buttons.set(value, button);
      group.append(button);
    }
    apply();
  });
})();
