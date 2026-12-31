'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const base = 'https://example.test/UFI-Gate/';
const site = path.resolve(__dirname, '../site');
const api = 'https://api.github.com/repos/nanbeiluduo/UFI-Gate';
const failures = [];

async function test(browser) {
  const page = await browser.newPage({ reducedMotion: 'reduce', colorScheme: 'light', hasTouch:true });
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => failures.push(error.message));
  await page.route(base + '**', route => {
    const file = path.resolve(site, new URL(route.request().url()).pathname.slice('/UFI-Gate/'.length));
    return file.startsWith(site + path.sep) ? route.fulfill({ path: file }) : route.abort();
  });
  let mode = 'offline';
  let requests = 0;
  await page.route(api + '**', route => {
    const request = route.request();
    const endpoint = request.url().slice(api.length);
    if (request.headers().authorization) failures.push('Unexpected browser token');
    requests++;
    if (mode === 'offline') return route.abort();
    if (mode === 'limited') return route.fulfill({ status:429, headers:{ 'Retry-After':'60' } });
    if (!endpoint) return route.fulfill({ json:{
      stargazers_count:63, subscribers_count:2, forks_count:3, open_issues_count:7, created_at:'2026-01-01T12:00:00Z'
    } });
    if (endpoint.startsWith('/releases?')) return route.fulfill({ json:mode === 'empty' ? [] : [
      { tag_name:'v3.0.0', published_at:'2027-01-01T00:00:00Z', assets:[
        { name:'example-arm32.js', download_count:23 }, { name:'update.json', download_count:35 }
      ] },
      { tag_name:'<img onerror=alert(1)>', published_at:'2026-11-11T00:00:00Z', assets:[] }
    ] });
    if (endpoint.startsWith('/stats/')) return route.fulfill({ status:202, json:{} });
    if (endpoint.startsWith('/languages')) return route.fulfill({ json:{ Go:30, CSS:10 } });
    return route.fulfill({ json:[{}] });
  });
  await page.clock.install();
  await page.goto(base + 'stats.html');
  const done = () => page.waitForSelector('#refresh:enabled');
  await done();
  await page.click('#refresh');
  await done();
  assert((await page.textContent('#sync')).includes('上次同步'));
  const snapshot = await page.evaluate(() => window.UFIStatsData);
  assert.equal(await page.textContent('#stars'), snapshot.repo.value.stars.toLocaleString('zh-CN'));
  await page.selectOption('#range','0');
  assert.equal(await page.locator('.bars button').count(), snapshot.releases.value.length);
  await page.click('[data-kind="all"]');
  const sum = snapshot.releases.value.reduce((n,r) => n+r.arm64+r.arm32+r.openwrt+r.other,0);
  assert((await page.textContent('#range-total')).includes(sum.toLocaleString('zh-CN')));
  await page.selectOption('#range','6');
  const bars = page.locator('.bars button');
  await bars.first().focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await bars.nth(1).getAttribute('aria-pressed'),'true');
  assert((await page.textContent('#detail a')).includes(snapshot.releases.value[4].tag));
  await page.click('#theme-toggle');
  assert.equal(await page.getAttribute('html','data-theme'),'dark');
  for (const width of [1440,1024,921,881,810,768,500,390,381,360,320]) {
    await page.setViewportSize({ width, height:850 });
    const problems = await page.evaluate(() => [...document.querySelectorAll('html,.site-header .wrap,section,.sync,.filters,#platforms,.language-list,#detail,#metrics')]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => [el.className,el.scrollWidth,el.clientWidth]));
    assert.deepEqual(problems, [], width + 'px: ' + JSON.stringify(problems));
  }
  await page.click('#menu');
  assert(await page.isVisible('a[href="index.html#updates"]'));
  await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('#menu','aria-expanded'),'false');
  await bars.last().tap();
  assert.equal(await bars.last().getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getAttribute('#detail a','href'), 'https://github.com/nanbeiluduo/UFI-Gate/releases/tag/' + encodeURIComponent(snapshot.releases.value[0].tag));
  mode = 'live';
  await page.click('#refresh');
  await done();
  assert.equal(await page.textContent('#stars'),'63');
  assert.equal(await page.textContent('#packages'),'23');
  assert.equal(await page.textContent('#metrics a:nth-last-child(2) b'),'6');
  assert.equal(await page.locator('#chart img').count(),0);
  assert.equal(await page.locator('.heatmap span').count(), snapshot.activity.value.length * 7);
  assert((await page.textContent('#range-total')).includes('58'));
  assert((await page.textContent('#languages')).includes('75.0%'));
  mode = 'offline';
  await page.reload();
  await done();
  assert.equal(await page.textContent('#stars'),'63');
  mode = 'empty';
  await page.click('#refresh');
  await done();
  assert.equal(await page.textContent('#packages'),'0');
  assert.equal(await page.textContent('#chart p'),'暂无公开版本');
  mode = 'limited';
  await page.clock.fastForward(301000);
  await page.waitForFunction(() => document.querySelector('#sync').textContent.includes('限流'));
  const before = requests;
  await page.click('#refresh');
  await done();
  assert.equal(requests,before);
  mode = 'live';
  await page.clock.fastForward(61000);
  await page.waitForFunction(() => document.getElementById('packages').textContent === '23');
  await done();
  assert.equal(requests - before, 3);
  assert.deepEqual(failures,[]);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try { await test(browser); console.log('Project statistics browser checks passed'); }
  finally { await browser.close(); }
})().catch(error => { console.error(error, failures); process.exitCode = 1; });
