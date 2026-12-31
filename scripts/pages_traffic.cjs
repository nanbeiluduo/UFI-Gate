// The only code that reads the repository traffic secret. Never publish raw responses.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const repo = 'nanbeiluduo/UFI-Gate';
const base = 'https://api.github.com/repos/' + repo + '/traffic/';
const publicURL = 'https://nanbeiluduo.github.io/UFI-Gate/js/traffic-data.js';
const prefix = 'globalThis.UFITraffic = ';
const endpoints = {
  views: 'views?per=day', clones: 'clones?per=day',
  referrers: 'popular/referrers', paths: 'popular/paths'
};
const series = key => key === 'views' || key === 'clones';
const valid = n => Number.isSafeInteger(n) && n >= 0;
function counts({ count, uniques }) {
  if (!valid(count) || !valid(uniques) || uniques > count) throw new Error('Invalid traffic counts');
  return { count, uniques };
}
function dayKey(value, at) {
  const day = new Date(value).toISOString().slice(0,10);
  if (day !== value.slice(0,10) || day < '2008-01-01' || Date.parse(day) > at) throw new Error('Invalid day');
  return day;
}
function publicLabel(key, raw) {
  if (typeof raw !== 'string' || raw.length > 512) return '';
  // Drop URL parameters, fragments, credentials, local addresses and arbitrary titles.
  const value = raw.split(/[?#]/, 1)[0];
  if (/[\x00-\x1f\\]|github_pat_|gh[pousr]_/i.test(value)) return '';
  if (key === 'paths') {
    const root = '/' + repo;
    if (value !== root && !value.startsWith(root + '/')) return '';
    const url = new URL(value, 'https://github.com');
    if (url.pathname !== root && !url.pathname.startsWith(root + '/')) return '';
    return url.pathname;
  }
  const host = value.replace(/^https?:\/\//i, '').split('/')[0];
  if (!/^[a-z0-9][a-z0-9.-]{0,126}$/i.test(host) || /^[\d.]+$/.test(host)) return '';
  return host;
}
function normalize(key, raw, at) {
  if (!valid(at) || !at || at > Date.now() + 60000) throw new Error('Invalid timestamp');
  if (series(key)) {
    const days = {};
    for (const row of raw[key]) {
      const {count, uniques} = counts(row);
      days[dayKey(row.timestamp, at)] = [count, uniques];
    }
    return { at, ...counts(raw), days };
  }
  if (!Array.isArray(raw)) throw new Error('Invalid ranking');
  const items = [];
  for (const row of raw.slice(0,10)) {
    const label = publicLabel(key, key === 'paths' ? row.path : row.referrer);
    if (label) items.push({ label, ...counts(row) });
  }
  return { at, items };
}
// Revalidate the previous deployment and cache. Neither is executable input.
function restore(raw) {
  const clean = {};
  for (const key of Object.keys(endpoints)) {
    const row = raw?.[key];
    if (!row) continue;
    try {
      if (series(key)) {
        const days = Object.entries(row.days).map(([timestamp, [count, uniques]]) => ({timestamp, count, uniques}));
        clean[key] = normalize(key, { ...row, [key]: days }, row.at);
      } else {
        const field = key === 'paths' ? 'path' : 'referrer';
        clean[key] = normalize(key, row.items.map(r => ({ ...r, [field]: r.label })), row.at);
      }
    } catch { /* A malformed section must not discard other history. */ }
  }
  return clean;
}
function merge(previous, incoming) {
  const result = { ...previous };
  for (const [key, row] of Object.entries(incoming)) {
    const old = result[key];
    const [earlier, latest] = old?.at > row.at ? [row, old] : [old, row];
    result[key] = series(key) ? { ...latest, days: { ...earlier?.days, ...latest.days } } : latest;
  }
  return result;
}
async function collect(previous, token, request = fetch) {
  const updates = {};
  const failed = [];
  if (token) {
    for (const [key, endpoint] of Object.entries(endpoints)) {
      try {
        const res = await request(base + endpoint, {
          redirect:'error', signal:AbortSignal.timeout(12000),
          headers: { Authorization: 'Bearer ' + token, Accept:'application/vnd.github+json',
            'X-GitHub-Api-Version':'2026-03-10' }
        });
        if (!res.ok) {
          failed.push(key + ' HTTP ' + res.status);
          if ([401,403,429].includes(res.status)) break;
          continue;
        }
        updates[key] = normalize(key, await res.json(), Date.now());
      } catch { failed.push(key); }
    }
  } else failed.push('missing GH_TRAFFIC_TOKEN');
  return { data:merge(previous, updates), failed, updated:Object.keys(updates).length };
}
async function previousSnapshot(cache, request = fetch) {
  let previous = {};
  try { previous = restore(JSON.parse(fs.readFileSync(cache,'utf8'))); } catch { /* first run */ }
  try {
    const response = await request(publicURL, { redirect:'error', signal:AbortSignal.timeout(10000), cache:'no-store' });
    if (response.ok) {
      const text = (await response.text()).trim();
      if (text.startsWith(prefix) && text.endsWith(';')) {
        const published = restore(JSON.parse(text.slice(prefix.length,-1)));
        previous = merge(previous, published);
      }
    }
  } catch { /* use the independent Actions cache */ }
  return previous;
}
async function build() {
  const cache = path.resolve(__dirname, '../dist/pages-traffic.json');
  const site = path.resolve(__dirname, '../site/js/traffic-data.js');
  const previous = await previousSnapshot(cache);
  const { data, failed, updated } = await collect(previous, process.env.GH_TRAFFIC_TOKEN);
  if (failed.length) console.warn('::warning::Traffic snapshot incomplete. Keeping available data. ' + failed.join(', '));
  if (Object.keys(data).length) {
    const json = JSON.stringify(data);
    fs.mkdirSync(path.dirname(cache), { recursive:true });
    fs.writeFileSync(cache, json + '\n');
    fs.writeFileSync(site, prefix + json + ';\n');
  }
  console.log('Updated GitHub traffic sections:', updated, 'of 4');
}
if (require.main === module) build().catch(() => { console.error('Failed to write traffic snapshot'); process.exitCode = 1; });
module.exports = { collect, previousSnapshot, restore, merge };
