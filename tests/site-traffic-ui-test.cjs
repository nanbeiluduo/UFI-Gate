'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const base = 'https://example.test/UFI-Gate/';
const site = path.resolve(__dirname,'../site');
const at = Date.parse('2026-12-30T12:00:00Z');
const values = [22,28,14,38,44,36,57,43,62,45,32,46,34,52];
function series(factor, unique) {
  const days = {};
  for (let i=0; i<35; i++) {
    if (i === 18) continue;
    const count = Math.round(values[(i+1)%14] / factor);
    days[new Date(at - i * 86400000).toISOString().slice(0,10)] = [count, Math.round(count*.55)];
  }
  return {at,days,count:Object.values(days).slice(0,14).reduce((n,[v]) => n+v,0),uniques:unique};
}
const sample = {
  views:series(1,186), clones:series(5,43),
  referrers:{at,items:['Google','github.com','bing.com','example.org'].map((label,i) => ({label,count:161-42*i,uniques:96-25*i}))},
  paths:{at,items:['','/releases','/blob/main/docs/OPENWRT.md','/issues'].map((p,i) =>
    ({label:'/nanbeiluduo/UFI-Gate'+p,count:205-51*i,uniques:92-24*i}))}
};
async function test(browser) {
  const page = await browser.newPage({hasTouch:true,reducedMotion:'reduce',colorScheme:'light'});
  page.setDefaultTimeout(6000);
  const failures = [];
  page.on('pageerror',e=>failures.push(e.message));
  let snapshot = {};
  await page.route('**/*', route => {
    const url=route.request().url();
    if (url.includes('/traffic/') || route.request().headers().authorization) failures.push(url);
    if (!url.startsWith(base)) return route.abort();
    if (url.endsWith('/traffic-data.js')) return route.fulfill({contentType:'application/javascript', body:'globalThis.UFITraffic = '+JSON.stringify(snapshot)+';'});
    const file=path.resolve(site,new URL(url).pathname.slice('/UFI-Gate/'.length));
    return file.startsWith(site + path.sep) ? route.fulfill({path:file}) : route.abort();
  });
  await page.clock.setFixedTime(at + 60000);
  await page.goto(base+'stats.html');
  assert(await page.isVisible('#traffic-empty'));
  assert.equal(await page.isVisible('#traffic-body'),false);
  snapshot=sample;
  await page.reload();
  assert.equal(await page.locator('#traffic-summary strong').nth(1).textContent(),'186');
  assert.equal(await page.locator('#traffic-plot svg path').count(),2);
  assert.equal(await page.locator('#referrers li').count(),4);
  assert.equal(await page.locator('#paths a').nth(1).getAttribute('href'),'https://github.com/nanbeiluduo/UFI-Gate/releases');
  const plot=page.locator('#traffic-plot');
  await plot.focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.textContent('#traffic-readout time'),'2026-12-29');
  await page.selectOption('#traffic-range','30');
  await plot.focus();
  await page.keyboard.press('Home');
  for(let i=0;i<11;i++) await page.keyboard.press('ArrowRight');
  assert.match(await page.textContent('#traffic-readout'),/无记录/);
  await page.selectOption('#traffic-range','0');
  assert.equal(await plot.getAttribute('aria-valuemax'),'34');
  await page.selectOption('#traffic-range','14');
  await page.tap('[data-flow=clones]');
  assert.match(await page.textContent('#traffic-readout'),/独立克隆者/);
  await page.tap('[data-flow=views]');
  for(const width of [1440,1024,820,768,390,360,320]){
    await page.setViewportSize({width,height:1550});
    await page.emulateMedia({colorScheme:width<=390?'dark':'light'});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const errors=await page.evaluate(()=>[...document.querySelectorAll('html,#traffic,#traffic-body,#rankings,#traffic-plot,#traffic-trends')]
      .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.id,e.clientWidth,e.scrollWidth]));
    assert.deepEqual(errors,[],width+'px overflow '+JSON.stringify(errors));
    await plot.tap({position:{x:28,y:80}});
    assert.notEqual(await page.textContent('#traffic-readout time'),'2026-12-30');
    if(process.env.STATS_SCREENSHOTS && [1440,390,320].includes(width)) {
      const dir=path.resolve(__dirname,'../dist/stats-check');
      fs.mkdirSync(dir,{recursive:true});
      await page.evaluate(()=>{
        document.querySelector('#traffic-time').textContent='近 14 天 · 模拟数据预览';
        document.getElementById('traffic').scrollIntoView({block:'center'});
      });
      await page.locator('#traffic').screenshot({path:path.join(dir,'traffic-'+width+'.png')});
    }
  }
  snapshot={clones:{at, count:0,uniques:0,days:{}},paths:{at,items:[]}};
  await page.reload();
  assert(await page.isDisabled('[data-flow=views]'));
  assert.equal(await page.textContent('#traffic-readout'),'暂无每日记录');
  assert.match(await page.textContent('#paths'),/暂无记录/);
  assert.match(await page.textContent('#referrers'),/等待同步/);
  assert.deepEqual(failures,[]);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try {await test(browser); console.log('Traffic page browser checks passed');}
  finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
