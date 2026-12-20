// This renderer is shared by the portal, the editable canvas and the preview frame.
(() => {
  'use strict';
  const pages = {login:'认证首页',waiting:'等待审批',success:'认证成功',restricted:'访问受限'};
  const fresh = () => ({
    schema:2,accent:'#2364ea',background:'#f1f5f9',radius:18,
    pages:Object.fromEntries(Object.keys(pages).map(k=>[k,{before:[],after:[]}])),shared:[]
  });
  const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  function bytes(n) {
    return n >= 1073741824 ? (n/1073741824).toFixed(2)+' GiB' :
      n >= 1048576 ? (n/1048576).toFixed(1)+' MiB' : Math.round(n/1024)+' KiB';
  }
  function values(data = {}) {
    const s = data.state || {}, d = s.device || {};
    const used = (d.DayUp || 0) + (d.DayDown || 0);
    return {
      network:data.title, usage:bytes(used),
      quota:d.Quota?.Daily ? bytes(Math.max(0,d.Quota.Daily-Math.max(0,used-(d.DailyBase || 0)))) : '不限量',
      status:!data.enabled ? '免认证' : ({online:'已连接',limited:'已限速',quota:'配额用尽',blocked:'已限制'})[s.status] || '等待认证',
      expiry:d.Until > 0 ? new Date(d.Until*1000).toLocaleString('zh-CN') : '—',
      rate:'↑ '+bytes(d.RateUp || 0)+'/s   ↓ '+bytes(d.RateDown || 0)+'/s',
      address:d.IP || '—',date:new Date().toLocaleDateString('zh-CN')
    };
  }
  function update(root, data) {
    const fields = values(data);
    for (const span of root.querySelectorAll('[data-pt-field]')) span.textContent = fields[span.dataset.ptField] || '—';
  }
  function photo(src, alt, cls) {
    const img = node('img', '', cls);
    img.src = src;
    img.alt = alt || '';
    return img;
  }
  function render(items, root, data, edit = false) {
    root.replaceChildren();
    const fields = values(data);
    for (const b of items || []) {
      const k = b.type;
      if (!edit && (b.notice?.disabled || b.notice?.mode === 'popup')) continue;
      const el = node(k === 'faq' ? 'details' : 'div', '', 'pt-block pt-'+k);
      if (b.size) el.style.fontSize = b.size+'px';
      if (b.color) el.style.color = b.color;
      el.style.textAlign = b.align || (k === 'hero' ? 'center' : 'left');
      const aspect = b.ratio && b.ratio !== 'auto' ? b.ratio.replace(':','/') : '';
      if (k === 'hero') {
        el.dataset.variant = b.variant || 'wave';
        if (aspect) el.style.aspectRatio = aspect;
        if (b.image) el.style.backgroundImage = 'linear-gradient(#0004,#0007), url("'+b.image+'")';
        if (b.logo) el.append(photo(b.logo,'Logo','pt-logo'));
        else {
          const wifi = node('span','','pt-wifi');
          wifi.setAttribute('aria-hidden','true');
          el.append(wifi);
        }
        el.append(node('strong',b.text),node('small',b.detail));
      } else if (k === 'image') {
        if (b.image) {
          const img = photo(b.image,b.text);
          img.style.width = (b.width || 100)+'%';
          img.style.aspectRatio = aspect;
          el.append(img);
        } else if (edit) el.append(node('span','＋ 上传图片'));
      } else if (k === 'button') {
        const a = node('a',b.text || '了解更多','button');
        if (!edit && /^https?:\/\//i.test(b.url || '')) {
          a.href = b.url;
          a.rel = 'noopener noreferrer';
          a.target = '_blank';
        }
        el.append(a);
      } else if (k === 'container') {
        render(b.children,el,data,edit);
        if (edit && !el.childElementCount) el.append(node('span','双列容器 · 添加内容'));
      } else if (k === 'faq') {
        el.append(node('summary',b.text),node('div',b.detail));
      } else if (Object.prototype.hasOwnProperty.call(fields,k)) {
        const value = node('strong',fields[k] || '—');
        value.dataset.ptField = k;
        el.append(node('span',b.text),value);
      } else if (k === 'notice') {
        el.append(node('span',b.text));
        if (b.children?.length) {
          const body = node('div','','pt-stack');
          render(b.children,body,data,edit);
          el.append(body);
        }
      } else if (!['divider','space'].includes(k)) {
        el.append(node('span',b.text));
        if (b.detail) el.append(node('span',b.detail));
      }
      root.append(el);
    }
  }
  function style(root,t) {
    root.style.setProperty('--pt-accent',t.accent);
    const rgb = [1,3,5].map(i=>parseInt(t.accent.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
    root.style.setProperty('--pt-ink',rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722>0.179?'#000000':'#ffffff');
    root.style.setProperty('--pt-background',t.background);
    root.style.setProperty('--pt-radius',t.radius+'px');
    root.dataset.pattern = t.pattern || 'plain';
    root.style.backgroundImage = t.backdrop ? 'url("'+t.backdrop+'")' : '';
    root.style.backgroundSize = t.backdrop ? 'cover' : '';
  }
  function popup(b, data, doc = document, preview = false, theme) {
    const rule = b.notice;
    const modal = node('dialog','','pt-dialog');
    modal.setAttribute('aria-label', b.text || '网络公告');
    const body = node('div','','pt-stack');
    render(b.children,body,data,preview);
    const ok = node('button','','primary');
    modal.append(node('h2',b.text || '网络公告'),body,ok);
    if (theme) style(modal,{...theme,backdrop:'',pattern:'plain'});
    const parent = doc===document && preview ? doc.getElementById('studio') : doc.body;
    parent.append(modal);
    let remaining = rule.seconds || 0;
    const tick = () => {
      ok.disabled = remaining > 0;
      ok.textContent = (rule.button || '我已知道')+(remaining ? ' · '+remaining+' 秒' : '');
    };
    tick();
    modal.oncancel = e => {if (remaining) e.preventDefault()};
    ok.onclick = () => {if (!remaining) modal.close()};
    modal.showModal();
    return new Promise(resolve => {
      const timer = setInterval(() => {
        if (!doc.hidden && remaining > 0) { remaining--; tick(); }
        if (!modal.isConnected || !remaining) clearInterval(timer);
      },1000);
      modal.onclose = () => {clearInterval(timer); modal.remove(); resolve()};
    });
  }
  function mount(doc,t,key,data) {
    style(doc.body,t);
    doc.body.classList.add('pt-active');
    const card = doc.getElementById('card');
    const p = t.pages[key] || t.pages.login;
    const groups = [p.before,p.after,t.shared];
    doc.querySelectorAll('.pt-region').forEach(el=>el.remove());
    const regions = groups.map(list=>{
      const el = node('div','','pt-region pt-stack');
      render(list,el,data);
      el.hidden = !el.childElementCount;
      return el;
    });
    card.before(regions[0]);
    card.after(regions[1],regions[2]);
    return groups.flat().filter(b=>b?.notice?.mode==='popup' && !b.notice.disabled);
  }
  window.UFITheme = {pages,fresh,render,style,mount,popup};
  if (!document.body.classList.contains('guest-page')) return;

  let theme, last, queue = Promise.resolve();
  const seen = new Set();
  function apply(key) {
    if (!theme || !key) return;
    if (last === key) return update(document,window.ufiPortalData);
    last = key;
    const notices = mount(document,theme,key,window.ufiPortalData);
    for (const b of notices) {
      const id = b.notice.id;
      queue = queue.then(async () => {
        if (seen.has(id) || last !== key) return;
        if (b.notice.daily) {
          const r = await fetch('/api/portal-notice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,page:key})});
          if (!r.ok || await r.json() !== true || last !== key) return;
        }
        seen.add(id);
        await popup(b,window.ufiPortalData);
      }).catch(()=>{});
    }
  }
  window.addEventListener('ufi-portal-state',e=>{
    document.body.dataset.portalState = e.detail;
    apply(e.detail);
  });
  fetch('/api/portal-theme').then(r=>r.ok?r.json():null).then(t=>{
    if (t?.pages && [1,2].includes(t.schema)) {theme=t; apply(document.body.dataset.portalState)}
  }).catch(()=>{});
})();
