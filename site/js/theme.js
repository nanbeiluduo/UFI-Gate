(function () {
  const key = 'ufi-site-theme';
  function explicit() {
    return document.documentElement.getAttribute('data-theme');
  }
  function current() {
    return explicit() || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }
  function paint(theme) {
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
      document.documentElement.style.colorScheme = theme;
    } else {
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.style.colorScheme = 'light dark';
    }
    const button = document.getElementById('theme-toggle');
    if (button) {
      const system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      const target = explicit() === system ? 'auto' : current() === 'dark' ? 'light' : 'dark';
      const names = { auto: '跟随系统', dark: '深色', light: '浅色' };
      button.dataset.next = target;
      button.dataset.mode = explicit() || 'auto';
      button.title = '当前' + names[button.dataset.mode] + '，切换至' + names[target];
      button.setAttribute('aria-label', button.title);
      if (!button.hasAttribute('data-icons')) button.textContent = names[target];
    }
    const payload = { type: 'ufi-theme', theme: explicit() || 'auto' };
    document.querySelectorAll('iframe').forEach((frame) => {
      try { if (frame.contentWindow) frame.contentWindow.postMessage(payload, location.protocol === 'file:' ? '*' : location.origin); } catch (e) { /* ignore */ }
    });
  }
  const button = document.getElementById('theme-toggle');
  if (button) {
    button.addEventListener('click', function () {
      const next = button.dataset.next;
      try { localStorage.setItem(key, next); } catch (e) { /* ignore */ }
      paint(next);
    });
  }
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!explicit()) paint('auto');
  });
  let stored = null;
  try { stored = localStorage.getItem(key); } catch (e) { stored = null; }
  paint(stored || 'auto');
  window.UFITheme = { paint: paint, current: current };
})();
