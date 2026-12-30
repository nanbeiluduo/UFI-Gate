// Data adapter for backend/web. Keep all simulated devices and edits local to this tab.
function createPreviewAPI(version) {
  'use strict';
  const E = UFIDemo.createPreview();
  const now = () => Math.floor(Date.now() / 1000);
  const { MiB } = E;
  function run(result) {
    if (!result.ok) throw Error(result.error);
    return result.detail || {};
  }
  E.reset();
  E.connect('phone');
  E.update(s => {
    const { pc, tablet, phone } = s.devices;
    pc.Name = 'MacBook Pro';
    pc.Note = '办公电脑';
    pc.DayDown = 2860 * MiB;
    pc.DayUp = 248 * MiB;
    pc.MonthBytes = 10240 * MiB;
    pc.Down = 31248 * MiB;
    pc.Up = 4200 * MiB;
    pc.Quota.Daily = 0;
    tablet.Note = '学习平板';
    tablet.DayDown = 368 * MiB;
    tablet.DayUp = 24 * MiB;
    tablet.MonthBytes = 2200 * MiB;
    tablet.Up = 256 * MiB;
    tablet.Down = 5240 * MiB;
    phone.Name = '访客手机';
    s.rates = Array.from({length:60}, (_, i) => ({
      Time: now() - (59 - i) * 5,
      Down: Math.round(MiB * (4.8 + 2*Math.sin(i/3) + 1.1*Math.sin(i) + .7*Math.cos(i*2.1))),
      Up: Math.round(MiB * (1.2 + .55*Math.sin(i/4) + .3*Math.cos(i*1.2)))
    }));
    pc.RateDown = s.rates.at(-1).Down;
    pc.RateUp = s.rates.at(-1).Up;
    s.config.Accent = '#2563eb';
  });
  E.deviceAction(E.PRESETS.tablet.MAC, 'allow');
  const mac = '02:00:00:00:00:42';
  E.deviceAction(mac, 'manual', {});
  const pending = E.byMac(E.load(), mac);
  E.deviceAction(mac, 'edit', {note:'小林的 iPhone',quota:pending.Quota});
  E.requestApproval(pending.id, '小林', '临时上网查资料');

  const key = 'd:' + E.PRESETS.tablet.MAC;
  const settings = {
    Enabled: true, MaxMinutes: 60,
    Plans: { study: { Name:'课后学习', Start:0, End:0, MiB:392, Count:1, RewardMiB:100, Category:'常识' } },
    Bindings: { [key]: { Plan:'study' } }, Logins:{}, Until:{},
    Bank:[{ ID:'first', Kind:'choice', Text:'1 GiB 等于多少 MiB？', Category:'常识',
      Options:['512','1024','2048'], Answer:'1024' }],
    Monitor:{ Enabled:true, Rules:{}, Stats:{
      web:{ Category:'网站',App:'example.org',Packets:406,Up:9*MiB,Down:98*MiB,MAC:E.PRESETS.pc.MAC,Last:now(),Source:'HTTP',Confidence:'高' },
      quic:{ Category:'协议',App:'QUIC',Packets:118,Up:2*MiB,Down:16*MiB,MAC:E.PRESETS.tablet.MAC,Last:now() }
    }}
  };
  const themeStore = { revision:0, published:null, draft:null, previous:null };
  const push = {approval:true};
  let autoCheck = false, serial = 0;
  const bonus = {}, answered = {}, attempts = {};
  function planFor(d) {
    const binding = settings.Bindings['d:'+d.MAC];
    return settings.Enabled && binding && !binding.Paused ? settings.Plans[binding.Plan] : null;
  }
  function balance(d) {
    const plan = planFor(d);
    if (!plan?.MiB) return {};
    const limit = (plan.MiB + (bonus[d.id] || 0)) * MiB;
    const used = d.DayDown + d.DayUp - d.DailyBase;
    return { ByteLimit:limit, Bytes:used, BytesLeft:Math.max(0,limit-used), InWindow:true, Exhausted:used>=limit };
  }
  function guardData(s) {
    const balances = {};
    for (const d of Object.values(s.devices)) balances['d:'+d.MAC] = balance(d);
    return { settings, accounts:s.accounts.map(a=>a.Name), balances, categories:[...new Set(settings.Bank.map(q=>q.Category))],
      capture:'浏览器模拟数据', features:{Apps:[], Patterns:0}, engine:{flows:12,streams:2,dns:18,metrics:{Frames:524}} };
  }
  function changeGuard(b) {
    const id = b.ID || 'sample-' + (++serial);
    const {Plans, Bindings, Bank, Monitor} = settings;
    switch (b.Action) {
      case 'guard': settings.Enabled = b.Enabled; break;
      case 'monitor': Monitor.Enabled = b.Enabled; break;
      case 'plan': Plans[id] = b.Plan; break;
      case 'deletePlan':
        if (Object.values(Bindings).some(item=>item.Plan===id)) throw Error('请先解除此计划的绑定');
        delete Plans[id]; break;
      case 'bind':
        if (b.Binding.Plan) Bindings[b.Key] = b.Binding;
        else delete Bindings[b.Key];
        break;
      case 'cap': settings.MaxMinutes = b.Minutes; break;
      case 'question':
        if (!b.Question.Text || !b.Question.Answer) throw Error('请填写题目和答案');
        if (b.Question.Kind==='choice' && !b.Question.Options.includes(b.Question.Answer)) throw Error('答案必须在选项中');
        settings.Bank = [...Bank.filter(q=>q.ID!==id), {...b.Question,ID:id}]; break;
      case 'deleteQuestion': settings.Bank = Bank.filter(q=>q.ID!==id); break;
      case 'watch': Monitor.Rules[id] = b.Rule; break;
      case 'deleteWatch': delete Monitor.Rules[id]; break;
      case 'clear': Monitor.Stats = {}; break;
      case 'detach': delete settings.Logins[b.Key.slice(2)]; break;
      case 'release': delete settings.Until[b.Key]; break;
      case 'punish': settings.Until[b.Key] = now()+Math.min(b.Minutes,settings.MaxMinutes)*60; break;
      default: throw Error('此守护操作需要真实设备');
    }
  }
  function dashboard(s) {
    const data = E.dashboard(s);
    data.version = version;
    data.arch = 'arm64';
    data.online = 0;
    data.approved = 0;
    for (const x of data.devices) {
      const d = x.device;
      const plan = planFor(d);
      x.minor = !!plan;
      x.guardUp = plan?.Up;
      x.guardDown = plan?.Down;
      if (settings.Until['d:'+d.MAC]>now()) x.status='blocked';
      else if (balance(d).Exhausted && !d.Banned) x.status='quota';
      if (d.connected) data.online++;
      if (['online','limited'].includes(x.status)) data.approved++;
    }
    return data;
  }
  function messages(s) {
    const items = s.messages.map(m=>({id:m.id, time:m.time, message:m.body, read:!m.unread,
      target:m.requestId?'approvals':'push', pushState:'off', kind:m.requestId?'approval':'admin'})).reverse();
    return {items, unread:items.filter(m=>!m.read).length, push, kinds:{admin:'管理员变更',approval:'上网审批',
      auth_failure:'认证异常',error:'服务异常',monitor:'流量监控',quota:'流量达到上限',quota_warning:'流量即将耗尽',
      update_available:'发现新版本',update_failed:'更新失败',update_result:'更新完成'}};
  }
  function admin(path, b, s) {
    switch (path) {
      case 'ready': return {setup:false};
      case 'login': return run(E.login(b.Username,b.Password));
      case 'logout': return run(E.logout());
      case 'password':
        if (b.Old !== s.admin.Password) throw Error('原密码不正确');
        run(E.changePassword(b.Username,b.New));
        return run(E.logout());
      case 'dashboard': return dashboard(s);
      case 'toggle': return run(E.toggleAuth(b.Enabled));
      case 'config': {
        if (!b) return {config:{...s.config,AdminName:s.admin.Name},hasRecoveryKey:true};
        if (b.Methods.includes('thirdparty')) throw Error('浏览器演示不加载外部验证服务，请选择本地认证方式。');
        const staged = UFIDemo.createPreview();
        staged.update(draft=>{ Object.assign(draft,s); });
        for (const part of ['auth','policy','appearance','system','push']) run(staged.saveSection(part,b));
        const config = staged.load().config;
        E.update(state=>{ state.config = {...config,SiteLogo:b.SiteLogo,PortalLogo:b.PortalLogo}; });
        return {};
      }
      case 'device': {
        if (b.Action==='delete' && s.requests.some(r=>r.MAC===b.MAC && r.Status==='pending')) throw Error('请先处理这台设备的上网申请');
        const op = b.Action==='rate' && !b.RateKBps ? 'rate-clear' : b.Action;
        const manual = !E.byMac(s,b.MAC) && ['trust','block','allow'].includes(op);
        return run(E.deviceAction(b.MAC,manual?'manual':op,{op:b.Action,rate:b.RateKBps,note:b.Note,quota:b.Quota}));
      }
      case 'decision': return run(E.decide(b.ID,b.Action,b.Reason));
      case 'prune': return run(E.prune());
      case 'accounts': return s.accounts.map(({Password,...info})=>info);
      case 'account':
        if (b.Action==='delete') {
          delete settings.Bindings['a:'+b.Name];
          return run(E.deleteAccount(b.Name));
        }
        run(E.addAccount(b.Name,b.Password,b.Expires));
        if (b.GuardPlan) settings.Bindings['a:'+b.Name] = {Plan:b.GuardPlan};
        E.update(state=>{ state.accounts.at(-1).Quota=b.Quota; });
        return {};
      case 'guard': return b ? changeGuard(b) : guardData(s);
      case 'portal-theme':
        if (!b) return themeStore;
        if (b.revision !== themeStore.revision) throw Error('主题已更新，请重新打开设计器');
        if (b.action==='save') themeStore.draft=b.theme;
        else {
          const previous = themeStore.published;
          themeStore.published = b.action==='rollback' ? themeStore.previous : b.action==='reset' ? null : b.theme;
          themeStore.previous = previous;
          if (b.action==='publish') themeStore.draft = null;
        }
        themeStore.revision++;
        return themeStore;
      case 'push-test': return run(E.pushTest());
      case 'remote-approval-test': return run(E.remoteTest());
      case 'notifications': return messages(s);
      case 'notifications/read': return run(E.update(state=>{
        for (const m of state.messages) if (b.All || m.id===b.ID) m.unread=false;
      }));
      case 'notifications/delete': return run(E.markMessages(b.All?'clear-all':'clear-read'));
      case 'notifications/settings': Object.assign(push,b.Push); return {};
      case 'update/settings': autoCheck=b.AutoCheck; return {};
      case 'update/check': return {};
      case 'update': {
        const note = window.UFIReleases?.summary.release;
        return { current:version, arch:'arm64', autoCheck, signatureReady:false,
          release:{version:note?.tag.slice(1),notes:note?.summary,url:note?.htmlUrl,checked:now()} };
      }
      case 'logs': return s.logs;
      case 'diagnostics': return {mode:'浏览器模拟',gateway:s.config.Gateway,lan:s.config.LAN,enabled:s.config.Enabled};
      default: throw Error('此操作仅在设备端可用');
    }
  }
  function guest(id, path, b, s) {
    const d = s.devices[id];
    const c = s.config;
    const guard = balance(d);
    const plan = planFor(d);
    const questions = settings.Bank.filter(q=>!plan?.Category || q.Category===plan.Category);
    const done = answered[id] || 0;
    const question = questions[done % questions.length];
    const until = settings.Until['d:'+d.MAC];
    if (until > now()) guard.Until=until;
    const quiz = c.Enabled && guard.Exhausted && !guard.Until && !d.Banned && !d.LimitReason && plan.Count && question ?
      {Text:question.Text, Options:question.Options, Done:done, Total:plan.Count, Token:question.ID+'-'+(attempts[id] || 0)} : null;
    switch (path) {
      case 'status': return {
        state:dashboard(s).devices.find(x=>x.device.id===id),enabled:c.Enabled,guard,quiz,serverTime:now(),
        accent:c.Accent,title:c.Title,subtitle:c.Subtitle,contact:c.Contact,warning:c.Warning,
        blockWarning:c.BlockWarning,portalLogo:c.PortalLogo,methods:c.Methods,
        request:s.requests.find(r=>r.MAC===d.MAC)
      };
      case 'request': return run(E.requestApproval(id,b.Name,b.Reason));
      case 'auth':
        if (b.Method==='captcha') return run(E.authCaptcha(id,b.Answer));
        return run(E.authAccount(id,b.Username,b.Password));
      case 'challenge': {
        E.renewCaptcha(id);
        const code = run(E.ensureCaptcha(id)).code;
        return {id:code,svg:'<svg xmlns="http://www.w3.org/2000/svg" width="140" height="48"><rect width="100%" height="100%" fill="#e2eeff"/><text x="16" y="34" font-size="28" letter-spacing="8" fill="#2547ac">'+code+'</text></svg>'};
      }
      case 'portal-theme': return themeStore.published;
      case 'portal-notice': return true;
      case 'answer': {
        if (!quiz || b.Token!==quiz.Token) throw Error('题目已更新');
        attempts[id]=(attempts[id] || 0)+1;
        const correct = b.Answer.trim()===question.Answer;
        if (correct) {
          answered[id]=done+1;
          if (answered[id]>=plan.Count) {
            bonus[id]=(bonus[id] || 0)+plan.RewardMiB;
            answered[id]=0;
          }
        } else if (plan.WrongMinutes) settings.Until['d:'+d.MAC]=now()+Math.min(plan.WrongMinutes,settings.MaxMinutes)*60;
        return {correct};
      }
      default: throw Error('此操作仅在设备端可用');
    }
  }
  return {
    connect(id) { E.connect(id); },
    request(id, url, body) {
      const prefix = id ? '/api/' : '/admin-api/';
      if (typeof url !== 'string' || !url.startsWith(prefix)) throw Error('浏览器演示仅支持模拟接口');
      const path = url.slice(prefix.length).split('?')[0];
      const state = E.load();
      return id ? guest(id,path,body,state) : admin(path,body,state);
    },
    sample() {
      const pc = E.load().devices.pc;
      if (!pc || !E.allowed(pc)) return;
      E.addTraffic('pc', (2 + Math.random()*7)*5*MiB);
      E.update(s=>{
        s.rates.at(-1).Time = now();
      });
    }
  };
}
