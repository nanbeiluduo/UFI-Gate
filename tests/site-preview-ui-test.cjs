'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { RELEASES } = require('../site/js/github.js');

require('../scripts/pages_preview.cjs');
const base = 'https://example.test/UFI-Gate/';
const site = path.resolve(__dirname, '../site');
const errors = [];

async function test(browser) {
  const page = await browser.newPage({ reducedMotion: 'reduce', colorScheme: 'light' });
  page.setDefaultTimeout(6500);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    const url = new URL(req.url());
    if (/^https?:/.test(url.protocol) && !req.url().startsWith(base) && url.hostname !== 'api.github.com') errors.push(req.url());
  });
  await page.setViewportSize({width:1440,height:1000});
  await page.route(base + '**', route => {
    const file = path.resolve(site, new URL(route.request().url()).pathname.slice('/UFI-Gate/'.length) || 'index.html');
    if (file.startsWith(site + path.sep) && fs.existsSync(file)) return route.fulfill({ path: file });
    errors.push(file);
    return route.abort();
  });
  await page.route('https://api.github.com/**', route => route.abort());
  const checkWidth = async () => {
    const problems = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('#preview,#screens,.platforms,.rail')]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => [el.className,el.scrollWidth,el.clientWidth]));
    assert.deepEqual(problems, [], 'overflow at ' + page.viewportSize().width + 'px ' + JSON.stringify(problems));
  };
  await page.clock.install();
  await page.goto(base);
  const snapshot = await page.evaluate(() => window.UFIReleases.summary);
  const stats = await page.evaluate(() => window.UFIStatsData);
  assert.equal(await page.textContent('#stats [data-star]'), stats.repo.value.stars.toLocaleString('zh-CN'));
  const downloads = stats.releases.value.reduce((n,r) => n+r.arm64+r.arm32+r.openwrt+r.other,0);
  assert.equal(await page.textContent('#stats [data-downloads]'), downloads.toLocaleString('zh-CN'));
  assert.equal(await page.textContent('[data-version]'), snapshot.release.tag);
  assert.equal(await page.locator('#release-list article').count(), 3);
  assert.equal(await page.locator('#release-list p').first().textContent(), snapshot.release.summary);
  assert.equal(await page.locator('#release-list a').first().getAttribute('href'), snapshot.release.htmlUrl);
  assert.equal(await page.locator('#download-actions a').count(), 2);
  const original = await page.evaluate(() => {
    UFIDemo.reset();
    return localStorage.getItem(UFIDemo.KEY);
  });
  await page.click('.hero-actions [href="#try"]');
  await page.waitForURL(base + '#try');
  const admin = page.frameLocator('#admin-screen');
  const guest = page.frameLocator('#guest-screen');
  const role = name => page.click('[data-role="'+name+'"]');
  const nav = name => admin.locator('[data-nav="'+name+'"]').click();
  const ready = selector => admin.locator(selector).first().waitFor();
  const confirm = async () => {
    const accept = admin.locator('#confirm-accept');
    await accept.waitFor();
    assert(await accept.isDisabled());
    await page.clock.fastForward(3300);
    await accept.click();
  };
  await ready('.recharts-area-curve');
  assert.equal(await admin.locator('[data-nav]').count(),16);
  assert.equal(await page.textContent('#updates h2'),'更新记录');
  assert.equal(await page.textContent('.nav [href="#updates"]'),'更新记录');
  assert.equal(await admin.locator('.stat').count(),4);
  await admin.locator('.switches button:first-child').click();
  await ready('.switches button:first-child[aria-pressed=true]');
  await admin.locator('#fold').click();
  await ready('body.folded');
  await admin.locator('#fold').click();
  const usage = () => admin.locator('.stat strong').nth(1).textContent();
  const initialUsage = await usage();
  await page.click('#pause');
  await page.clock.fastForward(5100);
  await admin.locator('[data-action=refresh]').click();
  assert.notEqual(await usage(), initialUsage);
  await page.click('#pause');
  const paused = await usage();
  await page.clock.fastForward(5100);
  assert.equal(await usage(),paused);
  await page.click('#expand');
  await page.locator('#preview.expanded').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#preview:not(.expanded)').waitFor();
  await ready('.switches button:first-child[aria-pressed=true]');
  await nav('appearance');
  await admin.locator('#title').fill('演示热点登录');
  await admin.locator('[data-action=save-settings]').click();
  await admin.getByText('设置已保存').waitFor();
  await admin.locator('[data-action=show-portal]').click();
  await guest.getByText('演示热点登录').waitFor();
  await guest.locator('[data-method=approval]').click();
  await guest.locator('#name').fill('访客测试');
  await guest.locator('#reason').fill('在线上课');
  await guest.locator('#submit').click();
  await guest.getByText('正在等待管理员').waitFor();
  await role('admin');
  await nav('approvals');
  await admin.locator('.request').filter({hasText:'访客测试'}).locator('[data-action=allow-request]').click();
  await admin.locator('#decisionReason').fill('同意');
  await admin.locator('#dialogForm .primary').click();
  await confirm();
  await admin.getByText('已同意',{exact:true}).first().waitFor();
  await role('phone');
  await guest.locator('#done').waitFor();
  await guest.locator('#done').click();
  await nav('devices');
  await admin.locator('.device').filter({hasText:'访客手机'}).locator('[data-action=device-rate]').click();
  await admin.locator('#manualRate').fill('128');
  await admin.locator('#dialogForm .primary').click();
  await ready('[data-action=device-rate-clear]');
  await role('tablet');
  await guest.locator('[value="512"]').check();
  await guest.locator('#gCheck').click();
  await guest.getByText('回答不正确',{exact:false}).waitFor();
  await guest.locator('[value="1024"]').check();
  await guest.locator('#gCheck').click();
  await guest.locator('#done').waitFor();
  await role('admin');
  for (const [name,selector] of Object.entries({
    accounts:'[data-action=new-account]', guard:'[data-guard=plan]',bank:'#qFilter',monitor:'#features',
    auth:'#sessionHours', policy:'#white',appearance:'#title', push:'#notification-settings',
    system:'#verified',updates:'#update-current',logs:'.log-row',about:'.about-hero',designer:'.workbench'
  })) {
    await nav(name);
    await ready(selector);
  }
  await admin.locator('.templates button').first().click();
  await admin.locator('[aria-label="保存草稿"]').click();
  await admin.getByText('草稿已保存').first().waitFor();
  await admin.locator('[aria-label="发布"]').click();
  await confirm();
  await admin.getByText('操作成功').first().waitFor();
  await role('phone');
  await guest.locator('[data-portal-state=success]').waitFor();
  await role('admin');
  await admin.locator('[title="返回管理后台"]').click();
  await page.click('#reset');
  await ready('.overview');
  assert.equal(await page.evaluate(() => localStorage.getItem(UFIDemo.KEY)), original);
  await role('phone');
  await guest.locator('#username').fill('guest');
  await guest.locator('#password').fill('wifi2026');
  await guest.locator('#submit').click();
  await guest.locator('#done').waitFor();
  await role('admin');
  for (const width of [1440,1024,970,810,768,390,360,320]) {
    await page.setViewportSize({ width, height:812 });
    await page.emulateMedia({ colorScheme: width % 3 ? 'dark' : 'light' });
    await checkWidth();
    const viewport = await page.locator('#admin-screen').evaluate(frame => ({
      width:frame.clientWidth, inner:frame.contentWindow.innerWidth, scroll:frame.contentDocument.documentElement.scrollWidth
    }));
    assert.equal(viewport.width,viewport.inner);
    assert(viewport.scroll <= viewport.inner + 1, JSON.stringify(viewport));
    assert.equal(await admin.locator('[data-quick=devices]').isVisible(),viewport.width<768);
    if (width===390) {
      await admin.locator('[data-quick=devices]').click();
      await ready('.device');
      await admin.locator('#menu').click();
      await nav('dashboard');
      await ready('.overview');
    }
    await page.click('[data-scene="guard"]');
    await guest.locator('#gQuiz').waitFor();
    await role('admin');
  }
  await page.click('#menu');
  await page.click('.nav [href="#updates"]');
  await page.waitForURL(base + '#updates');
  await page.emulateMedia({colorScheme:'dark'});
  for (const expected of ['light','dark','auto']) {
    await page.click('#theme-toggle');
    assert.equal(await page.getAttribute('#theme-toggle','data-mode'), expected);
    await admin.locator('html[data-theme="'+(expected==='auto'?'dark':expected)+'"]').waitFor({state:'attached'});
  }
  await page.goto(base + 'demo.html');
  await page.frameLocator('#screen').getByText('无线局域网').first().waitFor();
  await checkWidth();
  await page.click('#act-connect');
  await page.frameLocator('#screen').getByText('连接，从这里开始').first().waitFor();
  await page.click('[data-mode=admin]');
  await page.frameLocator('#screen').locator('#heading').waitFor();
  await checkWidth();

  const published = {
    tag_name: 'v8.0.3', body: '# UFI-Gate v8.0.3\n\n**新增**上网申请。\n\n## 安装包\n不展示',
    assets: [{ name: 'UFI-Gate-8.0.3-arm64.js', browser_download_url: RELEASES + '/download/v8.0.3/UFI-Gate-8.0.3-arm64.js' }]
  };
  await page.route('https://api.github.com/**/releases/latest', route => route.fulfill({ json: published }));
  await page.goto(base);
  await page.getByText('新增上网申请。',{ exact:true }).waitFor();
  assert.equal(await page.textContent('[data-version]'), published.tag_name);
  assert.equal(await page.locator('#release-list a').first().getAttribute('href'), RELEASES + '/tag/v8.0.3');
  assert.equal(await page.getAttribute('#download-actions a','href'), published.assets[0].browser_download_url);
  await page.click('#menu');
  await page.click('#navigation a[href="stats.html"]');
  await page.waitForURL(base + 'stats.html');
  await page.click('#menu');
  await page.click('#navigation a[href="index.html#updates"]');
  await page.waitForURL(base + 'index.html#updates');
  await page.click('#stats a[href="stats.html"]');
  await page.waitForURL(base + 'stats.html');
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try { await test(browser); console.log('Pages browser checks passed'); }
  finally { await browser.close(); }
})().catch(error => { console.error(error, errors); process.exitCode = 1; });
