'use strict'
window.ufiGuard = function({api,esc:e,bytes,dialog,toast,action,show,refresh,devices,current}) {
 const $=id=>document.getElementById(id)
 const entries=x=>Object.entries(x||{})
 const num=k=>Number($(k).value)
 const val=k=>$(k).value.trim()
 const opt=(k,l,v)=>`<option value="${e(k)}" ${k===v?'selected':''}>${e(l)}</option>`
 const choose=(id,label,items,v)=>`<label>${label}<select id="${id}">${items.map(([k,l])=>opt(k,l,v)).join('')}</select></label>`
 const field=(id,label,v='',t='text',props='')=>`<label>${label}<input id="${id}" type="${t}" value="${e(v)}" ${props}></label>`
 const number=(id,label,v=0,max=100000)=>field(id,label,v,'number',`min="0" max="${max}" required`)
 const btn=(op,label,key='',cls='')=>`<button type="button" class="${cls}" data-guard="${op}" data-key="${e(key)}">${label}</button>`
 const card=(title,commands,body)=>`<article class="card"><div class="row between"><h2>${title}</h2>${commands}</div>${body}</article>`
 const row=(title,note,buttons)=>`<div class="guard-row"><div><strong>${title}</strong><div class="muted">${note}</div></div><div class="row">${buttons}</div></div>`
 const empty=t=>`<p class="guard-empty">${t}</p>`
 const clock=m=>[Math.floor((m||0)%1440/60),m%60||0].map(x=>String(x).padStart(2,'0')).join(':')
 const minute=k=>{const [h,m]=val(k).split(':');return +h*60 + +m}
 const rates=p=>`↑ ${p.Up||'不限'}　↓ ${p.Down||'不限'} KiB/s`
 const cap=s=>s.MaxMinutes||60
 const planOptions=(s,v)=>choose('gPlan','守护计划',[['','不绑定'],...entries(s.Plans).map(([k,p])=>[k,p.Name])],v)
 const subjects=data=>[...devices().slice().sort((a,b)=>a.device.MAC.localeCompare(b.device.MAC)).map(({device:d})=>['d:'+d.MAC,(d.Note||d.Name||'设备')+' · '+d.MAC]),...data.accounts.sort().map(a=>['a:'+a,'账号 · '+a])]
 const kindNames={site:'网站',app:'应用',black:'全局黑名单',white:'全局白名单'}
 const modes={notify:'监控并通知',device:'通知并封禁设备',account:'通知并封禁账号'}
 async function save(Action,fields={}){
   await api('guard',{Action,...fields})
   await refresh()
   if(['guard','bank','monitor','accounts'].includes(current()))await show()
   toast('已保存')
 }
 async function confirmed(Action,fields,label){
   if(!await ufiAdminUI.confirm(label,'确认操作'))return false
   await save(Action,{...fields,Confirm:true})
 }
 function plan(s,ID){
   const p=s.Plans?.[ID]||{Minutes:60,Count:0,RewardMinutes:15,RewardMiB:100}
   dialog(ID?'编辑守护计划':'新建守护计划',field('gName','计划名称',p.Name,'text','required maxlength="32" placeholder="例如 放学后"')+
   `<h3>连接与用量</h3><div class="form-grid">${number('Minutes','每日连接分钟',p.Minutes,1440)}${number('MiB','时段流量 MiB',p.MiB,10000000)}
   ${field('Start','时段开始',clock(p.Start),'time','required')}${field('End','时段结束',clock(p.End),'time','required')}
   ${number('Up','上传 KiB/s',p.Up)}${number('Down','下载 KiB/s',p.Down)}</div>
   <p class="muted">配额或速率填 0 表示不限。北京时间，起止相同为全天，支持跨午夜。时段外不扣流量。</p>
   <h3>答题解锁</h3><div class="form-grid">${number('Count','每次答对题数',p.Count,100)}${field('Category','分类（留空为全部）',p.Category)}
   ${number('RewardMinutes','奖励分钟',p.RewardMinutes,1440)}${number('RewardMiB','奖励流量 MiB',p.RewardMiB,1000000)}
   ${number('Extra','每次答错加一题，上限',p.Extra,100)}${number('WrongMinutes','答错禁网分钟',p.WrongMinutes,10080)}</div>
   <p class="muted">题数为 0 时不启用答题。开启后请给所有设限项目填写奖励，并确保分类中有题目。禁网最长 ${cap(s)} 分钟。</p>`,
   ()=>save('plan',{ID,Plan:{Name:val('gName'),Category:val('Category'),Start:minute('Start'),End:minute('End'),...Object.fromEntries(['Minutes','MiB','Up','Down','Count','RewardMinutes','RewardMiB','Extra','WrongMinutes'].map(k=>[k,num(k)]))}}))
 }
 function question(s,ID){
   const q=s.Bank?.find(q=>q.ID===ID)||{}
   dialog(ID?'编辑题目':'新增题目',`<div class="form-grid">${choose('Kind','题型',[['choice','选择题'],['fill','填空题']],q.Kind)}${field('Category','分类',q.Category)}</div>
   <label>题目<textarea id="Text" required maxlength="500">${e(q.Text)}</textarea></label>
   <label id="gChoices">选项 · 每行一项，最多 8 项<textarea id="Options" rows="4">${e(q.Options?.join('\n'))}</textarea></label>
   ${field('Answer','正确答案（选择题填写选项原文）',q.Answer,'text','required maxlength="100"')}`,
   ()=>save('question',{ID,Question:{Category:val('Category'),Kind:val('Kind'),Text:val('Text'),Answer:val('Answer'),Options:val('Kind')==='choice'?val('Options').split('\n').map(x=>x.trim()).filter(Boolean):[]}}))
   $('Kind').onchange=()=>$('gChoices').hidden=val('Kind')==='fill'
   $('Kind').onchange()
 }
 function bind(s,Key){
   const b=s.Bindings?.[Key]||{}
   dialog('守护设置',`<p>${e(Key.slice(2))}</p>${planOptions(s,b.Plan)}
   <label class="row"><input type="checkbox" id="gActive" ${b.Paused?'':'checked'}>启用此对象的守护</label>
   <div class="form-grid">${number('gUp','上传 KiB/s',b.Up)}${number('gDown','下载 KiB/s',b.Down)}</div>
   <p class="muted">选择计划后可单独限速，填 0 沿用计划。关闭设备守护仍保留账号规则。</p>`,
   ()=>save('bind',{Key,Binding:{Plan:val('gPlan'),Paused:!$('gActive').checked,Up:num('gUp'),Down:num('gDown')}}))
 }
 const libraryHelp='插件不自带特征库。请从 <a href="https://www.openappfilter.com/" target="_blank" rel="noopener noreferrer">OAF 官网</a> 下载后，在「流量监控」中上传。'
 function watch(data,ID){
   const r=data.settings.Monitor.Rules?.[ID]||{}
   const apps=[...new Set([...data.features.Apps,'QUIC'])]
   const missing=r.Kind==='app'&&!apps.includes(r.Value)
   dialog(ID?'编辑监控规则':'新建监控规则',
   choose('gSubject','监控对象',[['','全部设备'],['minor','有守护计划的设备'],...subjects(data)],r.Subject)+
   choose('gKind','匹配方式',entries(kindNames),r.Kind)+
   field('gSite','域名或 IP（*.example.com 包含子域名）',r.Kind==='site'?r.Value:'','text','placeholder="example.com"')+
   choose('gApp','应用',[...(missing?[['','原应用不可用，请重新选择']]:[]),...apps.map(x=>[x,x])],r.Value)+
   (!data.features.Patterns?'<p id="gLibraryHelp" class="muted">当前仅可选择 QUIC 协议。'+libraryHelp+'</p>':'')+
   choose('gAction','命中后',entries(modes),r.Action)+
   '<p class="muted">仅高可信应用命中或直接命中网站才自动封禁。DNS 推测和 QUIC 只通知，端口推测仅统计。封禁持续到管理员解除。未登录账号时，封禁账号仅发送通知。外部推送请在消息推送中启用流量监控。</p>',
   async()=>{
    const Kind=val('gKind'),Action=val('gAction')
    const Rule={Subject:$('gSubject').value,Kind,Value:Kind==='app'?val('gApp'):Kind==='site'?val('gSite').toLowerCase():'',Action}
    if(Kind==='app'&&!Rule.Value)throw Error('请选择当前特征库中的应用')
    if(Action!=='notify')return confirmed('watch',{ID,Rule},'符合自动封禁条件时将立即限制上网，确认启用？')
    await save('watch',{ID,Rule})
   })
   $('gKind').onchange=()=>{
    const isApp=val('gKind')==='app'
    $('gSite').parentElement.hidden=val('gKind')!=='site'
    $('gApp').parentElement.hidden=!isApp
    if($('gLibraryHelp'))$('gLibraryHelp').hidden=!isApp
   }
   $('gKind').onchange()
 }
 function protection(data){
  const s=data.settings
  const plans=entries(s.Plans).map(([k,p])=>row(e(p.Name),[
    p.Minutes?p.Minutes+' 分钟/日':'',p.MiB?`${p.MiB} MiB · ${clock(p.Start)} 至 ${clock(p.End)}`:'',
    p.Up||p.Down?rates(p):'',p.Count?`答对 ${p.Count} 题 · ${e(p.Category||'所有分类')}${!data.categories?.some(c=>!p.Category||c===p.Category)?'（暂无题目）':''}`:''
  ].filter(Boolean).join('　')||'仅标记',btn('plan','编辑',k)+btn('deletePlan','删除',k,'danger'))).join('')
  const list=subjects(data).map(([k,label])=>{
   const b=s.Bindings?.[k],a=k.startsWith('d:')&&s.Logins?.[k.slice(2)],n=s.Until?.[k],u=data.balances[k]
   const locked=n===-1||n*1000>Date.now()
   const note=[b?e(s.Plans[b.Plan].Name)+(b.Paused?' · 已暂停':''):a?'':'未绑定',a?'关联账号 '+e(a):'',
     locked?(n===-1?'监控封禁中':'禁网至 '+new Date(n*1000).toLocaleString()):'',
     u?.TimeLimit?`已用 ${u.Seconds} 秒 · 剩余 ${u.SecondsLeft} 秒`:'',
     u?.ByteLimit?`已用 ${bytes(u.Bytes)} · 剩余 ${bytes(u.BytesLeft)}${u.InWindow?'':'（时段外）'}`:''].filter(Boolean).join('<br>')
   return row(e(label),note,btn('bind','守护设置',k)+(a?btn('detach','解除关联',k):'')+(locked?btn('release','紧急解除',k,'primary'):btn('punish','禁网处罚',k,'danger')))
  }).join('')
  return card('未成年守护',btn('guard',s.Enabled?'关闭守护':'开启守护','',s.Enabled?'':'primary'),
  `<p class="muted">设备和账号分别计量。任一耗尽即阻断，上传、下载分别取最严格的限制。账号累计各台设备的连接时长与流量。</p>
  <div class="row">${btn('cap','处罚上限 · '+cap(s)+' 分钟')}${btn('bank','管理题库')}</div>`)+
  card('守护计划',btn('plan','新建计划','','primary'),plans||empty('为不同年龄或使用场景设置用量和答题奖励。'))+
  card('设备与账号',btn('refresh','刷新用量'),list||empty('连接设备或创建上网账号后即可分配计划。'))
 }
 const upload=(id,text,ext)=>`<label class="guard-upload">${text}<input type="file" id="${id}" accept="${ext}"></label>`
 function bank(s){
   return card('题库 · '+(s.Bank?.length||0)+' 题',btn('question','新增题目','','primary'),
   `<div class="row"><a class="button" href="/admin-api/guard/template" download>下载 Excel 模板</a>${upload('import','导入 Excel','.xlsx')}</div>
   <p class="muted">保留表头，替换示例后上传。导入会追加题目，上限 1000 题。答题时按计划分类随机抽取。</p>
   <input id="qFilter" placeholder="搜索题目或分类" aria-label="搜索题目或分类">
   ${(s.Bank||[]).map(q=>row(e(q.Text),e(q.Category||'未分类')+' · '+(q.Kind==='fill'?'填空题':'选择题')+' · 答案 '+e(q.Answer),btn('question','编辑',q.ID)+btn('deleteQuestion','删除',q.ID,'danger'))).join('')||empty('还没有题目，可下载模板查看示例。')}`)
 }
 function monitor(data){
   const {settings:s,features:f}=data,m=s.Monitor
   const list=Object.values(m.Stats||{}).filter(x=>x.Packets>0).sort((a,b)=>b.Up+b.Down-a.Up-a.Down)
   const engine=data.engine||{},metrics=engine.metrics||{}
   const total=list.reduce((n,x)=>n+x.Up+x.Down,0)
   const groups=new Map()
   for(const x of list)groups.set(x.Category,(groups.get(x.Category)||0)+x.Up+x.Down)
   const summary=[...groups].sort((a,b)=>b[1]-a[1]).map(([name,n])=>row(e(name),'<progress value="'+n+'" max="'+(total||1)+'"></progress>',bytes(n)+' · '+Math.round(100*n/(total||1))+'%')).join('')
   const map=new Map([['','全部设备'],['minor','有守护计划的设备'],...subjects(data)])
   return card('流量追踪与服务识别',btn('monitor',m.Enabled?'关闭监控':'开启监控','',m.Enabled?'':'primary'),
    `<p>${e(!m.Enabled?'监控已关闭':data.capture||'等待采集')} · 累计 ${bytes(total)}</p><div class="dpi-summary">${[['跟踪连接',engine.flows],['重组中',engine.streams],['DNS 缓存',engine.dns],['队列丢弃',metrics.QueueDrops]].map(([label,n])=>'<div><span class="muted">'+label+'</span><strong>'+Number(n||0).toLocaleString()+'</strong></div>').join('')}</div>
    <p class="tiny">Go 识别引擎 · 已观察 ${metrics.Frames||0} 包 · 淘汰 ${metrics.Evictions||0} 条连接 · 重组受限 ${metrics.PrefixLimit||0} 次</p>
    <p class="muted">仅在获得授权的网络中启用。监控独立于守护计划，分析热点 IPv4 流量。加密或分片报文可能无法归类。QUIC 表示协议，无法据此确定具体应用。</p>`)+
   card('OpenAppFilter 特征库',upload('features',f.Patterns?'更新特征库':'上传特征库','.cfg,.bin,.zip'),
    `<p>${f.Patterns?e(f.Version)+' · '+e(f.Format)+' · '+f.Apps.length+' 个应用 · '+f.Patterns+' 条特征 · '+Number(f.States||0)+' 个 AC 状态 · 跳过 '+f.Skipped+' 条':f.LoadFailed?'特征库读取失败，请重新上传。':'尚未上传特征库'}</p>
    <p>${libraryHelp}</p>
    <p class="muted">支持 OAF v3 / v4 的 .cfg、.bin 或单库 .zip，最大 8 MiB。${f.Patterns?'更新会替换当前库，请复核按应用名称匹配的监控清单。':'未加载特征库时，仍可统计流量、监控网站和 IP、使用全局黑白名单及识别 QUIC 协议。'}</p>
    <p class="tiny">基于 <a href="https://github.com/destan19/OpenAppFilter" target="_blank" rel="noopener">OpenAppFilter 7.0.2</a> 改编 · © 2026 destan19(TT) · 不提供任何担保 · <a href="/OAF-NOTICE.txt" target="_blank">版权与免责声明</a> · <a href="/OAF-LICENSE.txt" target="_blank">GNU GPL v2 全文</a></p>`)+
   card('监控清单',btn('watch','新建规则','','primary'),entries(m.Rules).map(([id,r])=>row(e(kindNames[r.Kind]+' '+r.Value),e(map.get(r.Subject))+' · '+modes[r.Action],btn('watch','编辑',id)+btn('deleteWatch','删除',id,'danger'))).join('')||empty('可以监控应用、网站，或使用网址规则中的全局名单。'))+
   (summary?card('分类统计','',summary):'')+
   card('服务用量',btn('refresh','刷新统计')+btn('clear','清空统计','','danger'),list.map(x=>row(e(x.Category+' · '+x.App)+'　'+bytes(x.Up+x.Down),
    `${x.Source?'<span class="dpi-source">'+e(x.Source)+(x.Confidence?' · '+e(x.Confidence)+'可信':'')+'</span>':'历史记录'}${x.AppID?' · 应用 ID '+Number(x.AppID):''}${x.CategoryID?' · 分类 ID '+Number(x.CategoryID):''}<br>${e(x.MAC)} ${e(x.Account)} · ${new Date(x.Last*1000).toLocaleString()}<br>↑ ${bytes(x.Up)}　↓ ${bytes(x.Down)}　${x.Packets} 包<progress max="${total||1}" value="${x.Up+x.Down}"></progress>`,'')).join('')||empty('暂无流量记录'))
 }
 async function handle(op,k,data){
   const s=data.settings
   switch(op){
    case 'refresh':return show()
    case 'bank':return document.querySelector('[data-nav=bank]').click()
    case 'guard':return save(op,{Enabled:!s.Enabled})
    case 'monitor':return save(op,{Enabled:!s.Monitor.Enabled})
    case 'plan':return plan(s,k)
    case 'watch':return watch(data,k)
    case 'question':return question(s,k)
    case 'bind':return bind(s,k)
    case 'cap':return dialog('处罚上限',number('gMax','最长禁网分钟',cap(s),10080),()=>save('cap',{Minutes:num('gMax')}))
    case 'punish':return dialog('禁网处罚',`<p>${e(k.slice(2))}</p>`+number('gMinutes','禁网分钟',Math.min(10,cap(s)),cap(s)),()=>confirmed(op,{Key:k,Minutes:num('gMinutes')},'确认暂停该对象的互联网访问？'),'实施处罚')
    case 'release':case 'detach':return confirmed(op,{Key:k},op==='release'?'确认解除此对象的禁网处罚？':'确认解除账号关联并清除当前会话？')
    default:return confirmed(op,{ID:k},op==='clear'?'确认清空所有服务用量？':'确认删除这条记录？')
   }
 }
 async function render(page,auto=false){
  const data=await api(page==='bank'?'guard':'guard?summary=1')
  if(page!==current()||auto&&document.querySelector('dialog[open]'))return
  $('view').innerHTML=`<section class="guard-page">${page==='guard'?protection(data):page==='bank'?bank(data.settings):monitor(data)}</section>`
  $('view').querySelectorAll('[data-guard]').forEach(b=>b.onclick=()=>action(()=>handle(b.dataset.guard,b.dataset.key,data)))
  if($('qFilter'))$('qFilter').oninput=()=>document.querySelectorAll('.guard-row').forEach(r=>r.hidden=!r.firstChild.textContent.includes(val('qFilter')))
  for(const id of ['import','features'])if($(id))$(id).onchange=event=>action(async()=>{
   const input=event.target,file=input.files[0];input.value=''
   if(!file)return
   if(file.size>8*1024*1024)throw Error('文件不能超过 8 MiB')
   if(!await ufiAdminUI.confirm(id==='import'?'确认追加模板中的所有题目？':data.features.Patterns?'确认替换当前特征库？':'确认上传并启用此特征库？','确认上传'))return
   const res=await fetch('/admin-api/guard/'+id,{method:'POST',body:file})
   if(!res.ok)throw Error((await res.json()).error||'上传失败')
   await show();toast('导入成功')
  })
 }
 return {render,planOptions,manage:async(op,key)=>handle(op,key,await api('guard?summary=1'))}
}
