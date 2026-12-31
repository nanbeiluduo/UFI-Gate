'use strict';
const assert = require('node:assert/strict');
const { collect, previousSnapshot, restore, merge } = require('../scripts/pages_traffic.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const example = {
    views: { count:9, uniques:3, views:[
      { timestamp:'2026-12-01T00:00:00Z', count:5, uniques:3 },
      { timestamp:'2026-12-02T00:00:00Z', count:4, uniques:2 }
    ] },
    clones: { count:0, uniques:0, clones:[] },
    'popular/referrers': [
      { referrer:'Google', count:11, uniques:7, extra:'private' },
      { referrer:'https://example.org/path?q=private', count:2, uniques:1 },
      { referrer:'user:private@example.org', count:1, uniques:1 },
      { referrer:'192.168.0.1', count:1, uniques:1 }
    ],
    'popular/paths': [
      { path:'/nanbeiluduo/UFI-Gate/releases?x=private', title:'private', count:4, uniques:3 },
      { path:'/nanbeiluduo/UFI-Gate/../../private', count:3, uniques:3 },
      { path:'https://private.example/', count:3, uniques:1 }
    ]
  };
  const seen = [];
  const request = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    assert.equal(options.redirect, 'error');
    assert(url.startsWith('https://api.github.com/repos/nanbeiluduo/UFI-Gate/traffic/'));
    const key = url.split('/traffic/')[1].split('?')[0];
    seen.push(key);
    return Response.json(example[key]);
  };
  const { data, updated } = await collect({},'test-only',request);
  assert.equal(updated,4);
  assert.equal(seen.length,4);
  assert.equal(data.views.uniques,3);
  assert.deepEqual(data.views.days['2026-12-01'],[5,3]);
  assert.equal(data.clones.count,0);
  assert.deepEqual(data.referrers.items.map(r => r.label), ['Google','example.org']);
  assert.equal(data.paths.items.length,1);
  assert.doesNotMatch(JSON.stringify(data),/test-only|private|Authorization/);
  assert.deepEqual(restore(data),data);
  const skipped = await collect(data,'',request);
  assert.equal(seen.length,4);
  assert.equal(skipped.updated,0);
  assert.deepEqual(skipped.data,data);
  example.views = { count:12, uniques:4, views:[
    { timestamp:'2026-12-02T00:00:00Z', count:7, uniques:3 },
    { timestamp:'2026-12-16T00:00:00Z', count:5, uniques:2 }
  ] };
  const fresh = await collect(data, 'test-only', async (url, options) =>
    url.includes('/clones') ? new Response('', {status:500}) : request(url,options));
  assert.equal(fresh.updated,3);
  assert.deepEqual(fresh.data.clones,data.clones);
  assert.deepEqual(fresh.data.views.days, {'2026-12-01':[5,3], '2026-12-02':[7,3], '2026-12-16':[5,2]});
  assert.equal(fresh.data.views.count,12);
  assert.equal(fresh.data.views.uniques,4);
  const failed = await collect(data, 'test-only', async () => new Response('private',{status:403}));
  assert.deepEqual(failed.failed,['views HTTP 403']);
  assert.deepEqual(failed.data,data);
  const invalid = await collect(data,'test-only',async () => Response.json({count:-1}));
  assert.deepEqual(invalid.data,data);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'ufi-site-traffic-'));
  try {
    const cache = path.join(tmp,'traffic.json');
    fs.writeFileSync(cache, JSON.stringify({views:data.views, clones:data.clones}));
    const recovered = await previousSnapshot(cache, async (url,opts) => {
      assert.equal(new URL(url).host,'nanbeiluduo.github.io');
      assert.equal(opts.headers,undefined);
      return new Response('globalThis.UFITraffic = ' + JSON.stringify(fresh.data) + ';');
    });
    assert.deepEqual(recovered,merge({views:data.views,clones:data.clones},fresh.data));
    const existing = await previousSnapshot(cache, async () => new Response('globalThis.UFITraffic = eval("untrusted");'));
    assert.deepEqual(existing,{views:data.views,clones:data.clones});
    assert.deepEqual(await previousSnapshot(cache,async () => { throw new Error('offline'); }),existing);
  } finally { fs.rmSync(tmp, {recursive:true}); }
  console.log('Traffic collection and history checks passed');
})().catch(error => { console.error(error); process.exitCode=1; });
