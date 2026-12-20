(() => {
  const resources = new Map();
  let generation = 0;
  function load(url) {
    if (!resources.has(url)) resources.set(url, new Promise((resolve, reject) => {
      const css = url.endsWith('.css');
      const el = document.createElement(css ? 'link' : 'script');
      if (css) { el.rel = 'stylesheet'; el.href = url; }
      else el.src = url;
      el.onload = resolve;
      el.onerror = () => {
        resources.delete(url);
        el.remove();
        reject(Error('设计器资源加载失败，请重新进入'));
      };
      document.head.append(el);
    }));
    return resources.get(url);
  }
  window.leavePortalDesigner = reset => {
    generation++;
    window.UfiDesigner?.close(reset);
  };
  window.openPortalDesigner = async (view, api, back) => {
    const current = ++generation;
    view.textContent = '正在打开门户设计器…';
    try {
      const [store, settings] = await Promise.all([
        api('portal-theme'), api('config'), load('/portal-theme.css'), load('/portal-theme.js'),
        load('/ui/designer.css'), load('/ui/designer.js')
      ]);
      if (current === generation) window.UfiDesigner.open({store, config:settings.config, api, back});
    } catch (err) {
      if (current === generation) view.textContent = err.message;
    }
  };
})();
