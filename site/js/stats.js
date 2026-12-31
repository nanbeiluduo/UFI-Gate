(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { REPO_URL, RELEASES, formatCount: fmt, attachmentCount } = UFIGitHub;
  const { refresh, labels, merge, coreTTL } = UFIStats;
  const cacheKey = 'ufi-gate-stats-v1';
  const platforms = { arm64: 'ARM64', arm32: 'ARM32', openwrt: 'OpenWrt', other: '其他附件' };
  const packages = ['arm64', 'arm32', 'openwrt'];
  const sum = values => values.reduce((a, b) => a + b, 0);
  const percent = (n, total) => (total ? 100 * n / total : 0).toFixed(1) + '%';
  const time = ms => new Date(ms).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  function link(text, url) {
    const el = node('a', text);
    el.href = url;
    return el;
  }
  function keyLabel(key, text = platforms[key]) {
    const el = node('span', text, 'key');
    const dot = node('i');
    dot.style.background = 'var(--' + key + ')';
    el.prepend(dot);
    return el;
  }
  // Decorative waves echo the homepage. Chart geometry below is data-driven.
  const sky = $('skyline');
  let waves = '';
  for (let i = 0; i < 38; i++) {
    waves += '<path d="M-10 ' + (118 + i * 4) + ' C175 ' + (85 + i * 4) + ' 194 ' +
      (318 - i * 5) + ' 334 ' + (106 + i * 2) + ' Q411 ' + (-4 + i * 6) + ' 496 ' + (56 + i * 4) + '"/>';
  }
  sky.innerHTML = '<g fill="none" stroke="currentColor" stroke-width=".9">' + waves + '</g>' +
    [[292,51,6],[388,78,10],[425,31,4],[202,89,3],[326,89,3],[249,24,2],[460,99,3]].map(([x,y,s]) =>
      '<path transform="translate(' + x + ' ' + y + ') scale(' + s + ')" fill="white" d="M0-1Q.1-.1 1 0Q.1.1 0 1Q-.1.1-1 0Q-.1-.1 0-1"/>').join('');

  let cache;
  try { cache = JSON.parse(localStorage.getItem(cacheKey)); } catch {}
  let data = merge(window.UFIStatsData, cache);
  const value = key => data[key]?.value;
  const releases = () => value('releases') || [];
  let kind = 'packages';
  let selected = '';
  const overflow = new ResizeObserver(([entry]) => {
    const plot = entry.target;
    // Keep the oldest visible label intact when aligning to the newest release.
    const minWidth = plot.clientWidth < 540 ? 51 : 62;
    const columns = Math.max(1, Math.floor(plot.clientWidth / minWidth));
    plot.style.setProperty('--column', Math.floor(100 * plot.clientWidth / columns) / 100 + 'px');
    $('scroll-hint').hidden = plot.scrollWidth <= plot.clientWidth;
    const current = plot.querySelector('[aria-pressed=true]');
    if (current) plot.scrollLeft = current.offsetLeft - (plot.clientWidth - current.offsetWidth) / 2;
  });
  function distribution() {
    const counts = packages.map(key => sum(releases().map(r => r[key])));
    const total = sum(counts);
    $('packages').textContent = value('releases') ? fmt(total) : '—';
    let start = 0;
    const arcs = [];
    $('platforms').replaceChildren(...packages.map((key, i) => {
      const amount = counts[i];
      const length = total ? amount / total * 100 : 0;
      if (length) {
        const gap = length === 100 ? 0 : Math.min(0.65, length * 0.1);
        const arc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        for (const [name, v] of Object.entries({ cx:60, cy:60, r:53, pathLength:100,
          'stroke-dasharray': (length - gap) + ' 100', 'stroke-dashoffset': -start, stroke:'var(--' + key + ')' })) {
          arc.setAttribute(name, v);
        }
        arcs.push(arc);
        start += length;
      }
      const row = node('div');
      row.append(keyLabel(key), node('b', value('releases') ? fmt(amount) : '—'), node('span', total ? percent(amount, total) : '—'));
      return row;
    }));
    $('donut').replaceChildren(...arcs);
  }
  function chart() {
    const keys = kind === 'packages' ? packages : Object.keys(platforms);
    const rows = releases().slice(0, Number($('range').value) || undefined).reverse();
    const totals = rows.map(r => sum(keys.map(k => r[k])));
    const chart = $('chart');
    overflow.disconnect();
    $('scroll-hint').hidden = true;
    $('legend').replaceChildren(...keys.map(k => keyLabel(k)));
    $('range-total').textContent = rows.length ? rows.length + ' 个版本 · 共 ' + fmt(sum(totals)) + ' 次' : '';
    $('detail').replaceChildren();
    if (!rows.length) {
      chart.replaceChildren(node('p', value('releases') ? '暂无公开版本' : '暂时无法获取版本数据'));
      return;
    }
    const peak = Math.max(...totals);
    const unit = 10 ** Math.max(0, Math.floor(Math.log10(peak / 4)));
    const step = Math.max(1, Math.ceil(peak / (4 * unit)) * unit);
    const axis = node('div', null, 'axis');
    const plot = node('div', null, 'plot');
    const bars = node('div', null, 'bars');
    for (let i = 4; i >= 0; i--) axis.append(node('span', fmt(i * step)));
    plot.append(bars);
    chart.replaceChildren(axis, plot);
    function show(i) {
      const row = rows[i];
      selected = row.tag;
      for (const [j, bar] of Array.from(bars.children).entries()) bar.setAttribute('aria-pressed', String(j === i));
      const url = RELEASES + '/tag/' + encodeURIComponent(row.tag);
      const title = node('div');
      title.append(link(row.tag + ' ↗', url), node('span', new Date(row.date).toLocaleDateString('zh-CN') + ' 发布'));
      const values = node('div');
      for (const k of keys) values.append(keyLabel(k, platforms[k] + '  ' + fmt(row[k])));
      values.append(node('b', fmt(totals[i]) + ' 次'));
      $('detail').replaceChildren(title, values);
    }
    rows.forEach((row, i) => {
      const button = node('button');
      button.setAttribute('aria-label', row.tag + '，' + fmt(totals[i]) + ' 次下载');
      const stack = node('span', null, 'stack');
      stack.style.height = totals[i] / (4 * step) * 100 + '%';
      for (const k of keys) {
        if (!row[k]) continue;
        const segment = node('i');
        segment.style.cssText = 'background:var(--' + k + ');flex:' + row[k];
        stack.append(segment);
      }
      const label = node('span', row.tag, 'tag');
      label.title = row.tag;
      const number = node('span', fmt(totals[i]), 'bar-value');
      number.style.bottom = stack.style.height;
      button.append(stack, label, number);
      button.onfocus = button.onclick = button.onmouseenter = () => show(i);
      button.onkeydown = event => {
        if (event.key === 'ArrowRight') button.nextElementSibling?.focus();
        if (event.key === 'ArrowLeft') button.previousElementSibling?.focus();
      };
      bars.append(button);
    });
    const index = rows.findIndex(r => r.tag === selected);
    show(index < 0 ? rows.length - 1 : index);
    overflow.observe(plot);
  }
  $('range').onchange = () => { selected = ''; chart(); };
  document.querySelectorAll('[data-kind]').forEach(button => button.onclick = () => {
    kind = button.dataset.kind;
    for (const option of button.parentElement.children) option.setAttribute('aria-pressed', String(option === button));
    chart();
  });

  function activity() {
    const weeks = value('activity');
    if (!weeks?.length) {
      $('activity').replaceChildren(link('在 GitHub 查看提交活动 ↗', REPO_URL + '/graphs/commit-activity'));
      return;
    }
    const counts = weeks.flatMap(w => w.days);
    const peak = Math.max(...counts);
    const grid = node('div', null, 'heatmap');
    const info = node('div', null, 'hint');
    const caption = '近 ' + weeks.length + ' 周 · ' + fmt(sum(counts)) + ' 次提交';
    info.textContent = caption;
    for (const { week, days } of weeks) {
      days.forEach((n, i) => {
        const cell = node('span');
        const date = new Date((week + i * 86400) * 1000).toISOString().slice(0, 10);
        const text = date + ' · ' + fmt(n) + ' 次提交';
        cell.title = text;
        cell.setAttribute('aria-label', text);
        if (n) cell.style.background = 'color-mix(in srgb,var(--accent) ' + (20 + 80 * Math.sqrt(n / peak)) + '%,var(--tint))';
        cell.onpointerenter = cell.onclick = () => { info.textContent = text; };
        grid.append(cell);
      });
    }
    grid.onpointerleave = () => { info.textContent = caption; };
    const desc = node('div', null, 'activity-meta');
    desc.append(node('strong', fmt(counts.filter(n => n).length)), node('span', '个活跃日'), info);
    $('activity').replaceChildren(grid, desc);
  }
  function languages() {
    const rows = Object.entries(value('languages') || {}).sort((a,b) => b[1] - a[1]);
    if (!rows.length) {
      $('languages').replaceChildren(link('在 GitHub 查看代码 ↗', REPO_URL));
      return;
    }
    const total = sum(rows.map(r => r[1]));
    if (rows.length > 6) rows.push(['其他', sum(rows.splice(5).map(r => r[1]))]);
    const bar = node('div', null, 'language-bar');
    const list = node('div', null, 'language-list');
    rows.forEach(([name, bytes], i) => {
      const part = node('i');
      part.style.cssText = 'background:var(--lang' + i + ');flex:' + bytes;
      bar.append(part);
      const item = keyLabel('lang' + i, name);
      item.append(node('b', percent(bytes, total)));
      list.append(item);
    });
    $('languages').replaceChildren(bar, list);
  }
  function overview() {
    const repo = value('repo');
    for (const key of ['stars','forks','watchers']) $(key).textContent = fmt(repo?.[key]);
    if (repo) $('age').textContent = '创建于 ' + new Date(repo.created).toLocaleDateString('zh-CN');
    const issues = repo?.open - value('pulls');
    const items = [
      ['全部附件下载', attachmentCount(value('releases')), 'releases'],
      ['公开版本', value('releases')?.length, 'releases'],
      ['提交', value('commits'), 'commits/'], ['贡献者', value('contributors'), 'graphs/contributors'],
      ['分支', value('branches'), 'branches'], ['标签', value('tags'), 'tags'],
      ['开放 Issue', issues >= 0 ? issues : null, 'issues'], ['开放 PR', value('pulls'), 'pulls']
    ];
    $('metrics').replaceChildren(...items.map(([label, count, path]) => {
      const item = link(label, REPO_URL + '/' + path);
      item.append(node('b', fmt(count)));
      return item;
    }));
    $('timestamps').replaceChildren(...Object.entries(labels).map(([key, label]) =>
      node('span', label + ' · ' + (data[key] ? time(data[key].at) : '暂无数据'))));
  }
  function render(key) {
    if (!key || key === 'releases') { distribution(); chart(); }
    if (!key || key === 'activity') activity();
    if (!key || key === 'languages') languages();
    overview();
  }
  let busy = false;
  let retryAt = 0;
  let timer;
  async function update(force = false) {
    clearTimeout(timer);
    if (busy || document.hidden) return;
    if (retryAt > Date.now()) {
      if (force) $('sync').textContent = '限流中 · ' + time(retryAt) + ' 后重试';
      timer = setTimeout(update, retryAt - Date.now() + 100);
      return;
    }
    busy = true;
    $('refresh').disabled = true;
    $('sync').textContent = '正在同步 GitHub';
    try {
      const result = await refresh(data, { force, onChange(key, latest) {
        data = latest;
        render(key);
      } });
      retryAt = result.limitedUntil;
      if (result.updated) {
        try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
      }
      const status = $('sync');
      const core = Math.min(data.repo?.at || 0, data.releases?.at || 0);
      const failed = result.failed.length > 0;
      const label = retryAt ? 'GitHub 限流' : failed ? (result.updated ? '部分数据未更新' : '上次同步') : 'GitHub';
      status.dataset.state = failed ? 'stale' : 'ready';
      status.textContent = label + (core ? ' · ' + time(core) : '');
      status.title = retryAt ? '可于 ' + time(retryAt) + ' 后重试' : '星标与版本数据同步时间，其他指标见下方统计口径';
    } finally {
      busy = false;
      $('refresh').disabled = false;
      // Wait for all three fast-changing metrics to expire before polling again.
      const last = Math.max(data.repo?.at || 0, data.releases?.at || 0, data.pulls?.at || 0);
      const next = last + coreTTL - Date.now();
      const delay = retryAt > Date.now() ? retryAt - Date.now() : next;
      timer = setTimeout(update, delay > 0 ? delay + 100 : coreTTL);
    }
  }
  render();
  $('refresh').onclick = () => update(true);
  document.addEventListener('visibilitychange', () => update());
  update();
})();
