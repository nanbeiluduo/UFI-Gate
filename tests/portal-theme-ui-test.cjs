const {saveRecovery}=require('./recovery-helper.cjs');
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),state=fs.mkdtempSync(path.join(root,'dist','theme-ui-'));
const daemon=spawn(process.env.DEMO_BINARY||path.join(root,'ufi-gate-demo'),['--demo','--dir',state]);
let logs='';daemon.stderr.on('data',b=>logs+=b);const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{let browser;try{
 for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:8081/admin-api/ready')).ok)break}catch{}if(i===99)throw Error(logs);await sleep(100)}
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});const page=await browser.newPage(),errors=[];page.on('pageerror',e=>{console.error(e);errors.push(e.message)});page.setDefaultTimeout(12000);
 await page.goto('http://127.0.0.1:8081/#'+fs.readFileSync(path.join(state,'setup.token'),'utf8'));await page.locator('#user').fill('admin');await page.locator('#pass').fill('AdminPass123');await page.locator('#loginbtn').click();await saveRecovery(page);await page.locator('#view').waitFor();
 assert.equal(await page.locator('script[src="/ui/designer.js"]').count(),0);
 await page.locator('[data-nav=designer]').click();await page.locator('#studio .tiles').waitFor();
 const btn=name=>page.getByRole('button',{name,exact:true});
 const more=()=>page.locator('.more summary').click();
 const confirm=()=>page.locator('#confirm-accept').click();
 // Wait for dnd-kit to activate and detect the drop slot before releasing.
 // Scrolling the canvas can change the slot coordinates during the drag.
 async function dragToSlot(handle,slotId) {
   const slot=page.locator('[data-drop="'+slotId+'"]');
   await handle.hover();
   const start=await handle.boundingBox();
   assert(start,'Drag handle is not visible');
   const x=start.x+start.width/2,y=start.y+start.height/2;
   await page.mouse.move(x,y);
   await page.mouse.down();
   try {
     await page.mouse.move(x+40,y+12,{steps:8});
     await page.locator('.stage.dragging').waitFor();
     await slot.scrollIntoViewIfNeeded();
     const target=await slot.boundingBox();
     assert(target,'Drop slot is not visible: '+slotId);
     await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:16});
     await page.locator('[data-drop="'+slotId+'"].hot').waitFor();
   } finally {
     await page.mouse.up();
   }
   await page.locator('.stage.dragging').waitFor({state:'hidden'});
 }
 // The same slot must still accept a drop after undoing the first insert.
 const notice=page.locator('.pt-canvas>.pt-stack').first().locator('.pt-item .pt-notice');
 for(let attempt=0;attempt<2;attempt++){
   await dragToSlot(btn('公告'),'before-0');
   await notice.waitFor();
   assert.equal(await page.locator('.pt-item').count(),1);
   if(attempt===0){
     await btn('撤销').click();
     await notice.waitFor({state:'detached'});
   }
 }
 await page.locator('[data-kind=text]').click();await page.getByLabel('文字',{exact:true}).fill('<script>alert(1)</script> 欢迎');await page.getByLabel('文字',{exact:true}).blur();
 await page.getByRole('button',{name:'保存草稿',exact:true}).click();await page.locator('.pt-status').filter({hasText:'草稿已保存'}).waitFor();assert.equal(await(await fetch('http://127.0.0.1:8090/api/portal-theme')).json(),null);
 await page.getByRole('button',{name:'发布',exact:true}).click();await page.locator('#confirm-accept').click();await page.locator('.pt-status').filter({hasText:'操作成功'}).waitFor();
 const visitor=await browser.newPage();await visitor.goto('http://127.0.0.1:8090');await visitor.locator('.pt-active').waitFor();assert.equal(await visitor.locator('.pt-region script').count(),0);assert.equal(await visitor.locator('#admin-login').count(),1);
 const customBackground=()=>visitor.evaluate(()=>getComputedStyle(document.body).backgroundColor);
 const original=await customBackground();
 const cardColor=()=>visitor.locator('#card').evaluate(el=>getComputedStyle(el).backgroundColor);
 await visitor.getByRole('button',{name:'浅色',exact:true}).click();
 const light=await cardColor();
 await visitor.getByRole('button',{name:'深色',exact:true}).click();
 assert.notEqual(await cardColor(),light);
 assert.equal(await customBackground(),original);
 for(const key of ['login','waiting','success','restricted']){await page.getByLabel('页面',{exact:true}).selectOption(key);assert.equal(await page.locator('.pt-protected').count(),1)}
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:800});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow '+width+' '+JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&getComputedStyle(e).position!=='fixed').map(e=>({tag:e.tagName,cls:e.className,w:e.getBoundingClientRect().width})).slice(-15))))}
 await page.setViewportSize({width:1440,height:900});await page.getByLabel('页面',{exact:true}).selectOption('login');await page.getByRole('button',{name:'双列容器',exact:true}).click();await page.locator('.child-add').getByRole('button',{name:'正文'}).click();await page.getByLabel('文字',{exact:true}).fill('容器内文字');await page.getByLabel('文字',{exact:true}).blur();await page.getByRole('button',{name:'返回外层容器',exact:true}).click();
 await page.getByRole('button',{name:'撤销',exact:true}).click();await page.getByRole('button',{name:'重做',exact:true}).click();
 await more();const downloadWait=page.waitForEvent('download');await page.getByRole('button',{name:'导出主题',exact:true}).click();const download=await downloadWait;const exported=path.join(state,'export.json');await download.saveAs(exported);await page.getByLabel('导入主题',{exact:true}).setInputFiles(exported);await confirm();await page.locator('.pt-status').filter({hasText:'主题已导入'}).waitFor();
 await page.screenshot({path:path.join(root,'dist','portal-designer.png'),fullPage:true});
 await btn('城市蓝').click()
 await page.waitForTimeout(400)
 await page.screenshot({path:path.join(root,'dist','studio.png')})
 const upload=async (name,ratio)=>{
   await page.getByLabel('上传'+name,{exact:true}).setInputFiles(path.join(root,'backend','web','default-logo.png'));
   if(ratio) await page.getByLabel('裁切比例').selectOption(ratio);
   await btn('应用裁切').click();
   await page.locator('.cropper').waitFor({state:'detached'});
 };
 await page.locator('.pt-item').first().hover();
 await dragToSlot(page.locator('.pt-item .grip').first(),'after-0');
 await page.locator('.pt-canvas>.pt-stack').nth(1).locator('.pt-hero').waitFor();
 await btn('撤销').click();
 await btn('编辑品牌横幅').click();
 await upload('横幅图片','3:1');await upload('Logo');
 await page.getByTitle('重新裁切横幅图片').click();await btn('应用裁切').click();
 await page.getByText('页面背景',{exact:true}).click();await upload('背景图','9:16');
 await page.getByLabel('内置图纹').selectOption('aurora');
 await page.locator('[data-kind=image]').click();await upload('图片','4:3');
 assert.equal(await page.locator('.pt-item .pt-image img').count(),1);
 await page.getByLabel('插入区域').selectOption('shared');
 await page.locator('[data-kind=notice]').click();
 await page.getByLabel('文字',{exact:true}).fill('限次公告');
 await page.getByLabel('公告形式').selectOption('popup');
 await page.getByLabel('弹出频率').selectOption('limit');
 await page.getByLabel('确认按钮文字').fill('继续访问');
 await page.getByLabel('强制阅读秒数').fill('2');
 await page.locator('.child-add').getByRole('button',{name:'正文'}).click();
 await page.getByLabel('文字',{exact:true}).fill('欢迎使用测试网络');
 await btn('返回外层容器').click();
 await page.locator('.child-add').getByRole('button',{name:'图片'}).click();await upload('图片','16:9');
 await btn('返回外层容器').click();
 for(const [name,w] of [['平板',768],['电脑',1440],['手机',390]]){
   await btn(name).click();assert.equal(await page.getByLabel('预览宽度').inputValue(),String(w));
 }
 await btn('预览').click();
 const frame=page.frameLocator('iframe[title="访客预览"]');
 await frame.locator('dialog.pt-dialog').waitFor();
 assert.equal(await frame.locator('#authform').count(),1);
 assert.equal(await frame.locator('.pt-dialog img').count(),1);
 await btn('预览').click();
 await btn('发布').click();await confirm();await page.locator('.pt-status').filter({hasText:'操作成功'}).waitFor();
 await visitor.reload();await visitor.locator('dialog.pt-dialog').waitFor();
 const accept=visitor.locator('.pt-dialog button');
 assert(await accept.isDisabled());
 await visitor.keyboard.press('Escape');assert(await accept.isVisible());
 assert.equal(await visitor.locator('dialog.pt-dialog img').count(),1);
 await visitor.getByRole('button',{name:'继续访问',exact:true}).click();
 await visitor.reload();await visitor.locator('.pt-active').waitFor();await visitor.waitForLoadState('networkidle');
 assert.equal(await visitor.locator('.pt-dialog').count(),0);
 assert.equal(await visitor.locator('script[src*="designer"]').count(),0);
 await page.setViewportSize({width:390,height:844});await btn('模块').click();
 await btn('森林民宿').click();await page.waitForTimeout(350);
 await page.screenshot({path:path.join(root,'dist','studio-mobile.png')});
 await btn('编辑品牌横幅').click();await page.getByLabel('文字',{exact:true}).fill('手机编辑');await btn('画布').click();
 assert.equal(await page.locator('.pt-hero strong').textContent(),'手机编辑');
 await page.setViewportSize({width:1440,height:900});
 await more();await page.getByRole('button',{name:'恢复默认',exact:true}).click();await page.locator('#confirm-accept').click();await page.locator('.pt-status').filter({hasText:'操作成功'}).waitFor();assert.equal(await(await fetch('http://127.0.0.1:8090/api/portal-theme')).json(),null);
 assert.deepEqual(errors,[]);console.log('Theme UI passed: draft isolation, publish, text safety, protected controls, four states, responsive layout, containers, undo/redo, crops, popup limits, mobile, reset.');
 }finally{if(browser)await browser.close();daemon.kill()}})().catch(e=>{console.error(e);process.exitCode=1});
