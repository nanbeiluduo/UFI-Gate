'use strict';
const byId = id => document.getElementById(id);
const verify = byId('verify'), account = byId('account'), key = byId('key');
const saved = byId('saved'), finish = byId('finish');
let ticket = '', busy = false;
byId('host').textContent = location.host;

function step(index) {
  [verify, account, key].forEach((panel, i) => { panel.hidden = i !== index; });
  document.querySelectorAll('li').forEach((li, i) => {
    li.classList.toggle('done', i < index);
    if (i === index) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  byId('error').textContent = '';
  [verify, account, key][index].querySelector('h1').focus();
}
async function post(path, data, blob = false) {
  const r = await fetch(path, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  if (!r.ok) throw Error((await r.json()).error || '请稍后重试');
  return blob ? r.blob() : r.json();
}
async function run(fn) {
  if (busy) return;
  busy = true;
  byId('error').textContent = '';
  document.querySelectorAll('button').forEach(b => { b.disabled = true; });
  try { await fn(); } catch (e) { byId('error').textContent = e.message; }
  finally {
    document.querySelectorAll('button').forEach(b => { b.disabled = false; });
    finish.disabled = !saved.checked;
    busy = false;
  }
}
verify.onsubmit = e => {
  e.preventDefault();
  run(async () => {
    await post('/admin-api/install/verify', {Token:verify.elements.token.value.trim()});
    step(1);
  });
};
byId('back').onclick = () => step(0);
account.onsubmit = e => {
  e.preventDefault();
  run(async () => {
    const {username, password, repeat} = account.elements;
    if (password.value !== repeat.value) throw Error('两次密码输入不一致');
    const pending = await post('/admin-api/setup', {Token:verify.elements.token.value.trim(),Username:username.value.trim(),Password:password.value});
    ticket = pending.ticket;
    account.reset();
    verify.reset();
    step(2);
  });
};
byId('download').onclick = () => run(async () => {
  const blob = await post('/api/admin-access/download', {Ticket:ticket}, true);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'UFI-Gate-recovery-key.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  byId('download').textContent = '重新下载 TXT 密钥';
  saved.disabled = false;
});
saved.onchange = () => { finish.disabled = !saved.checked || busy; };
finish.onclick = () => run(async () => {
  if (!saved.checked || saved.disabled) return;
  await post('/api/admin-access/commit', {Ticket:ticket,Saved:true});
  location.replace('/');
});
byId('restart').onclick = () => location.reload();
