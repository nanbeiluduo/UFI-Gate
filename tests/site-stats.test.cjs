'use strict';
const assert = require('node:assert/strict');
const { versions, refresh, merge, labels } = require('../site/js/stats-api.js');
const { summarize } = require('../site/js/github.js');
const repo = { stargazers_count: 47, forks_count: 4, subscribers_count: 2, watchers_count: 47,
  open_issues_count: 6, created_at: '2026-01-01T00:00:00Z' };
const assets = [
  'UFI-Gate-2.2.0-arm64.js', 'UFI-Gate-2.2.0-arm32.js', 'UFI-Gate-2.2.0-arm64-update.tar.gz',
  'UFI-Gate-2.2.0-arm32-update.tar.gz', 'UFI-Gate-2.2.0-openwrt-aarch64_generic.apk',
  'UFI-Gate-2.2.0-openwrt-aarch64_generic.tar.gz', 'update-openwrt.json', 'update.json.sig',
  'UFI-Gate-2.2.0-source.zip', 'SHA256SUMS'
].map((name,i) => ({ name, download_count: i + 1 }));
const latest = { tag_name:'v2.2.0', published_at:'2026-12-25T00:00:00Z', assets };
const earlier = { ...latest, tag_name:'beta', prerelease:true, published_at:'2026-01-02T00:00:00Z' };
const [row] = versions([earlier, latest, { ...latest, draft:true }]);
assert.deepEqual(row, { tag:latest.tag_name, date:latest.published_at, arm64:4, arm32:6, openwrt:11, other:34 });
assert.equal(row.arm64 + row.arm32 + row.openwrt + row.other, summarize(repo, [latest], latest).downloads);
assert.equal(versions([earlier, { ...latest, draft:true }]).length, 1);
assert.throws(() => versions([{ ...latest, assets:[{}] }]));
const paths = [];
const request = async (url, init) => {
  assert.equal(init.headers.Authorization, undefined);
  const path = url.split('/UFI-Gate')[1];
  paths.push(path);
  if (!path) return Response.json(repo);
  if (path === '/releases?per_page=100&page=1') return Response.json([latest], { headers:{ Link:'<https://api.github.com/test?page=2>; rel="next"' } });
  if (path === '/releases?per_page=100&page=2') return Response.json([latest, earlier]);
  if (path === '/stats/commit_activity') return Response.json([{ week:1700000000, days:[0,1,0,3,0,2,0] }]);
  if (path === '/languages') return Response.json({ Go:500 });
  if (path === '/pulls?state=open&per_page=1') return Response.json([]);
  return Response.json([{}], { headers:{ Link:'<https://api.github.com/test?page=2>; rel="next", <https://api.github.com/test?per_page=1&page=218>; rel="last"' } });
};
(async () => {
  const { data, failed } = await refresh({}, { request });
  assert.deepEqual(failed, []);
  assert.equal(paths.length, Object.keys(labels).length + 1);
  assert.equal(data.releases.value.length, 2);
  assert.equal(data.repo.value.watchers, 2);
  assert.equal(data.commits.value, 218);
  assert.equal(data.pulls.value, 0);
  assert.deepEqual(merge(data, { repo:{ at:1, value:null } }), data);
  assert.equal((await refresh(data, { request })).updated, 0);
  const partial = await refresh(data, { force:true, request: async (url, init) => {
    if (url.endsWith('page=2')) throw new Error('Interrupted page');
    if (url.endsWith('commit_activity')) return new Response('', { status:202 });
    if (url.endsWith('/UFI-Gate')) return Response.json({ ...repo, stargazers_count:51 });
    return request(url, init);
  } });
  assert.deepEqual(partial.failed.sort(), ['activity','releases']);
  assert.equal(partial.data.repo.value.stars, 51);
  assert.equal(partial.data.releases, data.releases);
  assert.equal(partial.data.activity, data.activity);
  let requests = 0;
  const limited = await refresh(data, { force:true, request: async () => {
    requests++;
    return new Response('', { status:403, headers:{ 'x-ratelimit-remaining': '0' } });
  } });
  assert(limited.limitedUntil > Date.now() && requests <= 2);
  assert.deepEqual(limited.data, data);
  require('../site/js/stats-data.js');
  assert(globalThis.UFIStatsData.repo && globalThis.UFIStatsData.releases);
  console.log('Project statistics checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
