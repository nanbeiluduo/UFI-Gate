'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ufi-wrt-'));
const service = spawn(path.resolve(process.argv[2]), ['--demo', '--dir', dir], {stdio:'inherit'});
const base = 'http://127.0.0.1:8081';
(async () => {
  let browser;
  try {
    for(let i=0;i<80 && !fs.existsSync(path.join(dir,'setup.token'));i++)
      await new Promise(r=>setTimeout(r,100));
    const token = fs.readFileSync(path.join(dir,'setup.token'),'utf8').trim();
    browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
    const page = await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(7000);
    await page.goto('http://127.0.0.1:8090/generate_204');
    assert.equal(page.url(),base+'/install');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(process.env.WRT_SCREEN)await page.screenshot({path:process.env.WRT_SCREEN});
    await page.fill('[name=token]','wrong');
    await page.click('#verify button');
    await page.waitForSelector('#error:not(:empty)');
    await page.fill('[name=token]',token);
    await page.click('#verify button');
    await page.fill('[name=username]','admin');
    await page.fill('[name=password]','AlphaDemo892');
    await page.fill('[name=repeat]','AlphaDemo892');
    await page.click('#account button:not(.link)');
    await page.waitForSelector('#download');
    assert(await page.isDisabled('#finish'));
    const [download]=await Promise.all([page.waitForEvent('download'),page.click('#download')]);
    assert.match(fs.readFileSync(await download.path(),'utf8'),/UFIG-/);
    assert(await page.isDisabled('#finish'));
    await page.check('#saved');
    await page.click('#finish');
    await page.waitForSelector('#view');
    assert.equal(await page.locator('[data-nav=updates]').count(),0);
    assert(!fs.existsSync(path.join(dir,'setup.token')));
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'state.json'))).Config.Enabled,false);
    await page.goto(base+'/install');
    await page.waitForSelector('#view');
    assert.equal(page.url(),base+'/');
    assert.deepEqual(errors,[]);
    console.log('OpenWrt install, recovery download, commit and dashboard OK');
  } finally {
    if(browser)await browser.close();
    if(service.exitCode===null){
      const exit=new Promise(r=>service.once('exit',r));
      service.kill(); await exit;
    }
    fs.rmSync(dir,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1});
