// Shared by the static Pages build and visitors. Retain only public aggregates.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./github.js'));
  else root.UFIStats = factory(root.UFIGitHub);
})(globalThis, function (github) {
  'use strict';
  const { REPO, archOf } = github;
  const base = 'https://api.github.com/repos/' + REPO;
  const minute = 60000;
  const coreTTL = 5 * minute;
  const labels = {
    repo: '仓库', releases: '版本与下载', commits: '提交', activity: '提交活动',
    languages: '语言', contributors: '贡献者', pulls: '开放 PR', branches: '分支', tags: '标签'
  };
  function check(condition) {
    if (!condition) throw new Error('Incomplete GitHub data');
  }
  function repository(r) {
    const { stargazers_count: stars, forks_count: forks, subscribers_count: watchers,
      open_issues_count: open, created_at: created } = r;
    check([stars, forks, watchers, open].every(Number.isInteger) && Date.parse(created));
    return { stars, forks, watchers, open, created };
  }
  function versions(items) {
    return items.filter(r => !r.draft && r.published_at).map(r => {
      const row = { tag: r.tag_name, date: r.published_at, arm64: 0, arm32: 0, openwrt: 0, other: 0 };
      for (const { name, download_count: count } of r.assets) {
        check(Number.isSafeInteger(count) && count >= 0);
        const arch = archOf(name) || name.match(/-(arm32|arm64)-update\.tar\.gz$/i)?.[1].toLowerCase();
        const key = arch || (/openwrt.*\.(apk|tar\.gz)$/i.test(name) ? 'openwrt' : 'other');
        row[key] += count;
      }
      return row;
    }).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  }
  async function releases(read) {
    const rows = new Map();
    for (let page = 1; ; page++) {
      const { data, link } = await read('/releases?per_page=100&page=' + page);
      check(Array.isArray(data));
      for (const row of versions(data)) rows.set(row.tag, row);
      if (!link.includes('rel="next"') && data.length < 100) break;
      // A partial total must never replace a complete snapshot.
      check(page < 30);
    }
    return [...rows.values()].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  }
  // One item per page makes GitHub's last page number the total.
  function count(path) {
    return async read => {
      const { data, link } = await read(path + (path.includes('?') ? '&' : '?') + 'per_page=1');
      check(Array.isArray(data));
      const last = link.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/);
      check(last || !link.includes('rel="next"'));
      return last ? Number(last[1]) : data.length;
    };
  }
  const sources = {
    repo: async read => repository((await read('')).data),
    releases,
    commits: count('/commits'),
    activity: async read => {
      const { data } = await read('/stats/commit_activity');
      check(Array.isArray(data) && data.length && data.every(w => Number.isInteger(w.week) &&
        w.days?.length === 7 && w.days.every(Number.isInteger)));
      return data.slice(-12).map(({ week, days }) => ({ week, days }));
    },
    languages: async read => {
      const { data } = await read('/languages');
      check(data && !Array.isArray(data) && Object.values(data).every(Number.isInteger));
      return data;
    },
    contributors: count('/contributors'),
    pulls: count('/pulls?state=open'),
    branches: count('/branches'),
    tags: count('/tags')
  };
  function merge(...snapshots) {
    const result = {};
    for (const data of snapshots) {
      for (const key of Object.keys(sources)) {
        if (data?.[key]?.at > (result[key]?.at || 0)) result[key] = data[key];
      }
    }
    return result;
  }
  async function refresh(previous, { force = false, token, onChange, request = fetch, retryPending = false } = {}) {
    const data = merge(previous);
    const failed = [];
    let limitedUntil = 0;
    let updated = 0;
    const headers = { Accept: 'application/vnd.github+json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    async function read(path, allowRetry = retryPending) {
      const response = await request(base + path, {
        headers, cache: 'no-store', signal: AbortSignal.timeout(token ? 18000 : 8000)
      });
      if (response.status === 429 || (response.status === 403 && response.headers.get('X-RateLimit-Remaining') === '0')) {
        const reset = Number(response.headers.get('X-RateLimit-Reset')) || 0;
        const wait = Number(response.headers.get('Retry-After')) || 0;
        limitedUntil = Math.max(limitedUntil, Date.now() + minute, reset * 1000, Date.now() + wait * 1000);
      }
      // 202 means GitHub is computing statistics, not zero activity.
      if (response.status === 202 && allowRetry && path === '/stats/commit_activity') {
        await new Promise(resolve => setTimeout(resolve, 15000));
        if (!limitedUntil) return read(path, false);
      }
      if (response.status !== 200) throw new Error('GitHub ' + response.status);
      return { data: await response.json(), link: response.headers.get('Link') || '' };
    }
    const keys = Object.keys(sources).filter(key => {
      const ttl = ['repo', 'releases', 'pulls'].includes(key) ? coreTTL : 60 * minute;
      return force || !data[key] || Date.now() - data[key].at >= ttl;
    });
    async function worker() {
      while (keys.length && !limitedUntil) {
        const key = keys.shift();
        try {
          const value = await sources[key](read);
          data[key] = { at: Date.now(), value };
          updated++;
        } catch {
          failed.push(key);
          continue;
        }
        onChange?.(key, data);
      }
    }
    await Promise.all([worker(), worker()]);
    return { data, failed, limitedUntil, updated };
  }
  return { labels, versions, repository, merge, refresh, coreTTL };
});
