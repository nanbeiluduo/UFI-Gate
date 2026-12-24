window.ufiStartPortal=function(document,preview){'use strict';let data,method,challenge,token='',timer,thirdLoaded=false,waiting=false;const $=id=>document.getElementById(id);const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const label={account:'账号登录',captcha:'图形验证码',approval:'申请上网',thirdparty:'人机验证'};async function api(path,body){const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const v=await r.json();if(!r.ok)throw Error(v.error||'请求失败');return v}function err(e){$('error').textContent=e.message||String(e)}function bytes(n){return n>=1073741824?(n/1073741824).toFixed(2)+' GiB':n>=1048576?(n/1048576).toFixed(1)+' MiB':Math.round(n/1024)+' KiB'}let countdown,guarded=false
function guardScreen(){
 const {guard:g,quiz:q}=data
 const delta=(data.serverTime||Date.now()/1000)-Date.now()/1000
 const punished=g?.Permanent||g?.Until>0
 const admin=$('admin-login')
 if(admin)admin.hidden=!!punished
 clearInterval(countdown)
 if(g?.Exhausted&&!punished&&!q&&data.state.status!=='blocked'&&!data.state.device.LimitReason){
 guarded=true
 $('title').textContent='守护配额已用完'
 $('subtitle').textContent='暂时没有可用的答题任务。'
 $('content').innerHTML='<div class="help">请等待配额重置或联系管理员。</div><p>'+esc(data.contact)+'</p>'
 return true
 }
 if(!punished&&!q){
   if(guarded){guarded=false;waiting=true;$('error').textContent=''}
   return false
 }
 guarded=true
 if(punished){
   $('title').textContent='暂时禁止上网'
   $('subtitle').textContent=g.Permanent?'请联系管理员解除限制。':'处罚结束后将自动检查上网资格。'
   $('content').innerHTML='<div class="help" role="alert"><strong id="gTime"></strong></div><p>'+esc(data.contact)+'</p>'
   $('error').textContent=''
   if(g.Permanent){$('gTime').textContent='访问已被监控规则阻止';return true}
   const tick=()=>{
    const left=Math.max(0,Math.ceil(g.Until-Date.now()/1000-delta))
    $('gTime').textContent='剩余 '+Math.floor(left/60)+' 分 '+left%60+' 秒'
    if(!left&&!preview)clearInterval(countdown)
   }
   tick()
   if(!preview)countdown=setInterval(tick,1000)
   return true
 }
 $('title').textContent='答题解锁上网'
 $('subtitle').textContent='已答对 '+q.Done+' / '+q.Total+' 题'
 if(!preview&&$('gQuiz')?.dataset.token===q.Token)return true
 const fields=q.Options?.length?q.Options.map(v=>'<label class="row"><input type="radio" required name="solution" value="'+esc(v)+'">'+esc(v)+'</label>').join(''):'<input name="solution" required maxlength="100" aria-label="答案" placeholder="输入答案" autocomplete="off">'
 $('content').innerHTML='<progress style="width:100%" value="'+q.Done+'" max="'+q.Total+'"></progress><form id="gQuiz"><h3>'+esc(q.Text)+'</h3>'+fields+'<button class="primary" id="gCheck">提交答案</button></form>'
 const form=$('gQuiz')
 if(preview){form.inert=true;return true}
 form.dataset.token=q.Token
 form.onsubmit=async event=>{
   event.preventDefault()
   $('gCheck').disabled=true
   try{
    const result=await api('answer',{Token:q.Token,Answer:new FormData(form).get('solution')})
    await status(true)
    $('error').textContent=result.correct?'':'回答不正确，请再试一次。'
   }catch(ex){err(ex);if($('gCheck'))$('gCheck').disabled=false}
 }
 return true
}
async function status(initial=false){try{data=preview||await api('status');if(!preview)window.ufiPortalData=data;document.documentElement.style.setProperty('--accent',data.accent);applyPortalLogo(data.portalLogo);$('title').textContent=data.title;$('subtitle').textContent=data.subtitle;const s=data.state.status;const pending=data.request&&data.request.Status==='pending'&&data.request.Expires*1000>Date.now();if(!preview)window.dispatchEvent(new CustomEvent('ufi-portal-state',{detail:!data.enabled?'success':new URLSearchParams(location.search).get('reason')==='black'||s==='quota'||s==='blocked'?'restricted':s==='online'||s==='limited'?'success':pending?'waiting':'login'}));if(!data.enabled){clearInterval(countdown);if($('admin-login'))$('admin-login').hidden=false;$('content').innerHTML='<div class="help">网络认证未开启，您可以直接使用网络。</div>';return}if(guardScreen())return;if(!preview&&new URLSearchParams(location.search).get('reason')==='black'){$('title').textContent='此网站暂不可访问';$('content').innerHTML='<div class="help">'+esc(data.blockWarning)+'</div><p class="muted">'+esc(data.contact)+'</p>';return}if(s==='quota'||s==='blocked'){$('title').textContent=s==='quota'?'流量已达到上限':'设备暂不可上网';$('content').innerHTML='<div class="help">'+esc(s==='quota'?data.warning:'该设备已被管理员限制，请联系管理员。')+'</div><p class="muted">今日已用 '+bytes(data.state.device.DayUp+data.state.device.DayDown)+' · 累计 '+bytes(data.state.device.Up+data.state.device.Down)+'</p><p>'+esc(data.contact)+'</p>';return}if(s==='online'||s==='limited'){$('title').textContent=s==='limited'?'已连接 · 当前限速':'连接成功';$('subtitle').textContent='网络已为您准备好。';$('content').innerHTML='<div class="success-icon">✓</div><p>'+esc(s==='limited'?((data.state.device.ManualRateKBps||data.state.minor)?'管理员已设置设备限速，当前可以正常联网。':data.warning):'您已通过认证，可以正常使用网络。')+'</p><button class="primary" id="done">完成</button>';if(preview){$('done').disabled=true;return}$('done').onclick=()=>location.href='http://'+location.hostname+':8090/';return}const a=data.request;if(a&&a.Status==='pending'&&a.Expires*1000>Date.now()){waiting=true;$('title').textContent='正在等待管理员';$('content').innerHTML='<div class="help">上网请求已送达。审批结果会自动显示，无需重复申请。</div><p class="muted">'+esc(data.contact)+'</p>';return}if(initial||!method||waiting){waiting=false;method=(data.methods||[])[0];render();if(a&&a.Status==='deny')err('申请被拒绝：'+(a.DecisionReason||'请联系管理员'))}}catch(e){err(e)}}function applyPortalLogo(src){src=src||'/default-logo.png';const box=document.querySelector('.logo');if(box.dataset.src===src)return;box.dataset.src=src;box.classList.add('custom-logo');const img=new Image();img.alt='网络 Logo';img.onerror=()=>{img.onerror=null;img.src='/default-logo.png'};img.src=src;box.replaceChildren(img)}function render(){$('error').textContent='';const tabs=(data.methods||[]).map(m=>'<button type="button" data-method="'+m+'" class="'+(m===method?'active':'')+'">'+label[m]+'</button>').join('');let fields='';if(method==='account')fields='<label>上网账号<input id="username" autocomplete="username" required maxlength="64" placeholder="输入管理员提供的账号"></label><label>密码<input id="password" type="password" autocomplete="current-password" required maxlength="128" placeholder="输入密码"></label>';else if(method==='captcha')fields='<label>输入图片中的字符</label><div class="captcha"><img id="captcha" alt="图形验证码，点击更换"><input id="answer" required maxlength="8" autocomplete="off" placeholder="验证码"></div>';else if(method==='approval')fields='<label>您的称呼<input id="name" required maxlength="100" placeholder="方便管理员识别您"></label><label>申请理由<input id="reason" maxlength="1000" placeholder="例如：临时上网、查阅资料"></label>';else fields='<div id="thirdparty" class="help">正在载入验证服务…</div><p class="muted">验证服务需要通过白名单访问。连接失败时可选择其他认证方式。</p>';$('content').innerHTML='<div class="tabs">'+tabs+'</div><form id="authform">'+fields+'<button class="primary" id="submit">'+(method==='approval'?'发送上网请求':'验证并连接')+'</button></form>';$('content').querySelectorAll('[data-method]').forEach(b=>b.onclick=()=>{method=b.dataset.method;render()});if(preview){$('authform').inert=true;return}$('authform').onsubmit=submit;if(method==='captcha')newChallenge();if(method==='thirdparty')loadThird()}async function newChallenge(){try{const v=await api('challenge');challenge=v.id;$('captcha').src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(v.svg);$('captcha').onclick=newChallenge}catch(e){err(e)}}async function submit(e){e.preventDefault();$('submit').disabled=true;try{if(method==='approval')await api('request',{Name:$('name').value,Reason:$('reason').value});else await api('auth',{Method:method,Username:$('username')?.value||'',Password:$('password')?.value||'',ChallengeID:challenge||'',Answer:$('answer')?.value||'',Token:token});await status(true)}catch(e){err(e);if(method==='captcha')newChallenge()}finally{if($('submit'))$('submit').disabled=false}}function loadThird(){token='';window.ufiGateCaptchaResponse=v=>{token=String(v||'')};const renderWidget=()=>{const el=$('thirdparty');if(!el)return;el.innerHTML='';if(data.captchaProvider==='hcaptcha'&&window.hcaptcha)window.hcaptcha.render(el,{sitekey:data.captchaSite,callback:window.ufiGateCaptchaResponse,'expired-callback':()=>token=''});else if(data.captchaProvider==='turnstile'&&window.turnstile)window.turnstile.render(el,{sitekey:data.captchaSite,callback:window.ufiGateCaptchaResponse,'expired-callback':()=>token=''});else if(data.captchaProvider==='custom'&&window.ufiGateCaptchaRender)window.ufiGateCaptchaRender(el,{sitekey:data.captchaSite,callback:window.ufiGateCaptchaResponse});else el.textContent='验证服务未就绪，请尝试其他认证方式。'};if(thirdLoaded){renderWidget();return}const script=document.createElement('script');script.src=data.captchaProvider==='hcaptcha'?'https://js.hcaptcha.com/1/api.js?render=explicit':data.captchaProvider==='turnstile'?'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit':data.captchaScript;script.onload=()=>{thirdLoaded=true;renderWidget()};script.onerror=()=>err('无法加载验证服务，请选择其他认证方式');document.head.appendChild(script)}status(true);if(!preview)timer=setInterval(()=>status(),5000)};
if(document.body.classList.contains('guest-page'))window.ufiStartPortal(document);
