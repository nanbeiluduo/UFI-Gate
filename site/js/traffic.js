(() => {
  'use strict';
  const data = window.UFITraffic || {};
  const $ = id => document.getElementById(id);
  const { formatCount: fmt, REPO } = UFIGitHub;
  const day = 86400000;
  const dateKey = ms => new Date(ms).toISOString().slice(0, 10);
  const localTime = ms => new Date(ms).toLocaleString('zh-CN', { year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
  const labels = { views:'浏览量', clones:'克隆量', referrers:'访问来源', paths:'热门内容' };
  const unique = { views:'独立访客', clones:'独立克隆者' };
  const available = Object.keys(labels).filter(k => data[k]);
  if (!available.length) return;
  function node(tag, text, className) {
    const el = document.createElement(tag);
    el.textContent = text ?? '';
    if (className) el.className = className;
    return el;
  }
  $('traffic-empty').hidden = true;
  $('traffic-body').hidden = false;
  const oldest = Math.min(...available.map(k => data[k].at));
  const partial = available.length !== 4 || Date.now() - oldest > 12 * 3600000;
  $('traffic-time').textContent = '近 14 天 · ' + (partial ? '部分数据待更新' : localTime(oldest) + ' 同步');
  $('traffic-times').replaceChildren(...available.map(k => node('span', labels[k] + ' · ' + localTime(data[k].at))));
  for (const key of ['views','clones']) {
    for (const field of ['count','uniques']) {
      const item = node('div', field === 'count' ? labels[key] : unique[key]);
      item.append(node('strong', fmt(data[key]?.[field])));
      $('traffic-summary').append(item);
    }
  }
  const plot = $('traffic-plot');
  const range = $('traffic-range');
  let metric = data.views ? 'views' : 'clones';
  let index = 0;
  let dates = [];
  let x = () => 0;
  function inspect(next) {
    if (!dates.length) return;
    index = Math.min(dates.length - 1, Math.max(0, next));
    const date = dates[index];
    const pair = data[metric].days[date];
    const readout = $('traffic-readout');
    readout.replaceChildren(node('time', date));
    if (pair) {
      readout.append(node('span', labels[metric] + ' ' + fmt(pair[0]), 'volume'),
        node('span', unique[metric] + ' ' + fmt(pair[1]), 'unique'));
    } else readout.append(node('span','无记录'));
    plot.setAttribute('aria-valuenow', index);
    plot.setAttribute('aria-valuetext', [...readout.children].map(e => e.textContent).join('，'));
    $('day-marker').style.left = x(index) + 'px';
  }
  function draw() {
    const series = data[metric];
    if (!series) return;
    const days = Object.keys(series.days).sort();
    if (!days.length) {
      dates = [];
      plot.hidden = true;
      $('traffic-readout').textContent = '暂无每日记录';
      $('traffic-note').textContent = '';
      return;
    }
    plot.hidden = false;
    const end = Math.max(Date.parse(days.at(-1)), Date.parse(dateKey(series.at)));
    const elapsed = Math.round((end - Date.parse(days[0])) / day) + 1;
    const length = Number(range.value) || elapsed;
    dates = Array.from({length}, (_, i) => dateKey(end - (length - 1 - i) * day));
    const values = dates.map(d => series.days[d]);
    const max = Math.max(4, ...values.map(v => v?.[0] || 0));
    const step = Math.ceil(max / 4);
    const left = 12 + fmt(step * 4).length * 7;
    const width = Math.max(plot.clientWidth - left - 20, 1);
    const height = 148;
    x = i => left + (length === 1 ? width / 2 : i * width / (length - 1));
    const y = n => 12 + height * (1 - n / (4 * step));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width','100%');
    svg.setAttribute('height','194');
    svg.setAttribute('aria-hidden','true');
    function add(tag, attrs, text) {
      const child = document.createElementNS(svg.namespaceURI, tag);
      for (const [name,v] of Object.entries(attrs)) child.setAttribute(name, v);
      if (text) child.textContent = text;
      svg.append(child);
    }
    for (let i = 0; i <= 4; i++) {
      const level = i * step;
      add('line', { x1:left, y1:y(level), x2:left+width, y2:y(level), stroke:'var(--line)' });
      add('text', { x:left-9, y:y(level)+4, 'text-anchor':'end' }, fmt(level));
    }
    const ticks = Math.min(length, Math.max(2, Math.floor(width / 70)));
    for (let j = 0; j < ticks; j++) {
      const i = Math.round(j * (length - 1) / Math.max(1,ticks-1));
      add('text', { x:x(i), y:184, 'text-anchor':'middle' }, dates[i].slice(5).replace('-', '/'));
    }
    // Break both lines where GitHub omitted a date. A missing day is not a zero.
    for (const field of [0,1]) {
      const color = field === 0 ? 'var(--arm64)' : 'var(--arm32)';
      let path = '';
      values.forEach((row,i) => {
        if (!row) return;
        path += (values[i-1] ? 'L' : 'M') + x(i) + ' ' + y(row[field]);
        if (width / length > 12 || (!values[i-1] && !values[i+1])) {
          add('circle',{ cx:x(i), cy:y(row[field]), r:3, fill:color, stroke:'var(--card)' });
        }
      });
      if (path) add('path',{ d:path, stroke:color, fill:'none', 'stroke-width':2, 'stroke-linejoin':'round' });
    }
    const marker = node('i');
    marker.id = 'day-marker';
    plot.replaceChildren(svg, marker);
    plot.setAttribute('aria-valuemax', length - 1);
    const recorded = values.filter(Boolean).length;
    $('traffic-note').textContent = '按 UTC 日期统计 · 已记录 ' + recorded + ' 天' + (recorded < length ? '，空白日期暂无数据' : '') +
      (partial ? ' · ' + localTime(series.at) + ' 同步' : '');
    inspect(Math.max(0, values.findLastIndex(Boolean)));
  }
  if (!data.views && !data.clones) $('traffic-trends').hidden = true;
  for (const btn of document.querySelectorAll('[data-flow]')) {
    btn.disabled = !data[btn.dataset.flow];
    btn.setAttribute('aria-pressed', String(btn.dataset.flow === metric));
    btn.onclick = () => {
      metric = btn.dataset.flow;
      for (const el of btn.parentElement.children) el.setAttribute('aria-pressed', String(el === btn));
      draw();
    };
  }
  range.onchange = draw;
  plot.onpointerdown = plot.onpointermove = e => {
    if (!dates.length) return;
    const offset = e.clientX - plot.getBoundingClientRect().left - x(0);
    inspect(Math.round(offset / (x(1) - x(0) || 1)));
  };
  plot.onkeydown = event => {
    const next = { ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:dates.length-1 }[event.key];
    if (next == null) return;
    event.preventDefault();
    inspect(next);
  };
  new ResizeObserver(draw).observe(plot);
  draw();

  for (const key of ['referrers','paths']) {
    const target = $(key);
    const items = data[key]?.items;
    if (!items?.length) {
      target.append(node('p', items ? '近 14 天暂无记录' : '等待同步'));
      continue;
    }
    const max = Math.max(1, ...items.map(r => r.count));
    const list = node('ol');
    for (const {label, count, uniques} of items) {
      const row = node('li');
      const internal = key === 'paths' && (label === '/' + REPO || label.startsWith('/' + REPO + '/'));
      const name = node(internal ? 'a' : 'span', internal ? label.slice(REPO.length + 1) || '仓库首页' : label);
      if (internal) name.href = 'https://github.com' + label;
      name.title = label;
      row.style.setProperty('--share', (count / max * 100) + '%');
      row.append(name, node('b',fmt(count)), node('span',fmt(uniques)));
      list.append(row);
    }
    const head = node('div');
    head.append(node('span',key === 'referrers' ? '来源' : '页面'),node('span','浏览'),node('span','访客'));
    target.append(head,list);
  }
})();
