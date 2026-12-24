import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as jsxRuntime from 'react/jsx-runtime'
export {React,ReactDOM,jsxRuntime,Button,createRoot}
import {useState} from 'react'
import {createRoot, type Root} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {Button, Card, Chip} from '@heroui/react'
import {AreaChart, Area, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid} from 'recharts'
import {
  ShieldCheck, BookOpen, ChartNoAxesCombined, Activity, LayoutGrid, Smartphone, ClipboardCheck, Users, Fingerprint, Globe2, Palette, PanelsTopLeft,
  Bell, Settings2, Download, ScrollText, Info, Sun, Moon, Monitor, PanelLeftClose, PanelLeftOpen,
  X, LogOut, ArrowDownLeft, ArrowUpRight, HardDrive, CheckCheck, type LucideIcon
} from 'lucide-react'
import './workspace.css'

const icons:Record<string,LucideIcon> = {
  dashboard:LayoutGrid, devices:Smartphone, approvals:ClipboardCheck, accounts:Users, auth:Fingerprint,
  guard:ShieldCheck,bank:BookOpen,monitor:ChartNoAxesCombined,policy:Globe2, appearance:Palette, designer:PanelsTopLeft, push:Bell, system:Settings2, updates:Download,
  logs:ScrollText, about:Info
}
const themes = [['system','跟随系统',Monitor],['light','浅色',Sun],['dark','深色',Moon]] as const
function read(k:string){try{return localStorage.getItem('ufi-'+k)}catch{return null}}
function save(k:string,v:string){try{localStorage.setItem('ufi-'+k,v)}catch{/* Private WebView */}}
const media=matchMedia('(prefers-color-scheme: dark)')
let theme=read('theme')||'system'
function applyTheme(){
  const dark=theme==='dark'||(theme==='system'&&media.matches)
  document.documentElement.dataset.theme=dark?'dark':'light'
  document.documentElement.classList.toggle('dark',dark)
}
applyTheme()
media.addEventListener('change',applyTheme)
type NavProps={names:Record<string,string>,version:string,platform:string,go:(key:string)=>void,logout:()=>void}
function Sidebar({names,version,platform,go,logout}:NavProps){
  const [mode,setMode]=useState(theme)
  const [folded,fold]=useState(read('folded')==='1')
  const Fold=folded?PanelLeftOpen:PanelLeftClose
  return <>
    <div className="brand"><img id="brand-logo" src="/site-logo" alt=""/><strong>UFI-Gate</strong>
      <Button isIconOnly id="fold" variant="ghost" aria-label={folded?'展开侧栏':'折叠侧栏'} aria-expanded={!folded}
        onPress={()=>{fold(!folded);save('folded',folded?'0':'1');document.body.classList.toggle('folded',!folded)}}><Fold size={18}/></Button>
      <button id="nav-close" className="nav-close" aria-label="关闭导航"><X size={19}/></button>
    </div>
    <nav className="nav">{Object.entries(names).map(([key,name])=>{
      const Icon=icons[key]||Info
      return <button key={key} data-nav={key} title={name} aria-label={name} onClick={()=>go(key)}><Icon/><span>{name}</span></button>
    })}</nav>
    <footer>
      <div className="theme-modes" role="group" aria-label="显示主题">{themes.map(([key,name,Icon])=>
        <Button key={key} size="sm" variant="ghost" isIconOnly aria-label={name} aria-pressed={mode===key}
          onPress={()=>{theme=key;save('theme',key);setMode(key);applyTheme()}}><Icon size={16}/></Button>)}</div>
      <div className="side-version">{platform} · v{version}</div>
      <Button id="logout" variant="ghost" aria-label="退出登录" onPress={logout}><LogOut size={16}/><span>退出登录</span></Button>
    </footer>
  </>
}
type Point={Time:number,Up:number,Down:number}
type Dashboard={
  rates:Point[]|null,online:number,approved:number,limited:number,today:number,month:number,total:number,
  uptime:number,up:number,down:number,blocked:number,blackHits:number,
  requests:{ID:string,Status:string,Name:string,MAC:string,Reason:string,Created:number}[],
  devices:{device:{MAC:string,Note:string,Name:string,Up:number,Down:number}}[]
}
function bytes(n:number){
  const i=Math.min(4,Math.max(0,Math.floor(Math.log(Math.max(1,n))/Math.log(1024))))
  return (n/1024**i).toLocaleString('zh-CN',{maximumFractionDigits:i?2:0})+' '+['B','KiB','MiB','GiB','TiB'][i]
}
function clock(t:number){return new Date(1000*t).toTimeString().slice(0,8)}
function Metric({label,value,info,icon:Icon}:{label:string,value:string,info:string,icon:LucideIcon}){
  return <Card className="stat"><div><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><small>{info}</small></Card>
}
type OverviewProps={data:Dashboard,go:NavProps['go'],decide:(op:string,el:HTMLElement)=>void}
function Overview({data:d,go,decide}:OverviewProps){
  const [range,setRange]=useState(60)
  const points=(d.rates||[]).slice(-range)
  const requests=d.requests.filter(x=>x.Status==='pending')
  const top=d.devices.map(({device:x})=>({...x,n:x.Up+x.Down})).sort((a,b)=>b.n-a.n).slice(0,5)
  const pct=Math.min(100,Math.round(100*d.today/Math.max(1,d.month)))
  return <div className="overview">
    <div className="stats">
      <Metric label="活跃设备" value={d.online+' 台'} info={'已放行 '+d.approved+' 台 · 限速 '+d.limited+' 台'} icon={Smartphone}/>
      <Metric label="今日用量" value={bytes(d.today)} info="每日 00:00 重置 · UTC+8" icon={HardDrive}/>
      <Metric label="下载速率" value={bytes(d.down)+'/s'} info={'上传 '+bytes(d.up)+'/s'} icon={ArrowDownLeft}/>
      <Metric label="待处理申请" value={String(requests.length)} info={requests.length?'等待管理员审批':'暂无待处理申请'} icon={ClipboardCheck}/>
    </div>
    <div className="overview-grid">
      <Card className="plot">
        <div className="row between"><h2>网络流量</h2><div className="switches">{[12,60].map(n=>
          <Button key={n} size="sm" variant="ghost" aria-pressed={range===n} onPress={()=>setRange(n)}>{n/12} 分钟</Button>)}</div></div>
        <div className="chart-legend"><span><ArrowDownLeft size={16}/>下载</span><span><ArrowUpRight size={16}/>上传</span></div>
        <div className="plot-body" role="img" aria-label="最近上下行速率">
        {points.length===0?<div className="quiet"><Activity size={24}/>等待首个流量采样</div>:
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={points} margin={{top:8,right:10,left:0,bottom:0}}>
            <defs>{['Down','Up'].map((k,i)=><linearGradient id={'area'+k} x1="0" x2="0" y1="0" y2="1" key={k}>
              <stop offset="0%" stopColor={i?'var(--upload)':'var(--blue)'} stopOpacity={0.24}/>
              <stop offset="100%" stopColor={i?'var(--upload)':'var(--blue)'} stopOpacity={0.01}/>
            </linearGradient>)}</defs>
            <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="var(--line)"/>
            <XAxis dataKey="Time" tickFormatter={clock} minTickGap={32} stroke="var(--muted)" axisLine={false} tickLine={false} tickMargin={9}/>
            <YAxis width={72} tickFormatter={n=>bytes(n).replace(" ","")} tickCount={5} stroke="var(--muted)" axisLine={false} tickLine={false}/>
            <Tooltip isAnimationActive={false} labelFormatter={t=>clock(Number(t))} formatter={n=>bytes(Number(n))+'/s'}
             contentStyle={{background:'var(--card)',color:'var(--ink)',border:'1px solid var(--line)',borderRadius:12}}/>
            {['Down','Up'].map((k,i)=><Area key={k} dataKey={k} name={i?'上传':'下载'} type="monotone" dot={points.length===1}
              strokeWidth={2.4} stroke={i?'var(--upload)':'var(--blue)'} fill={'url(#area'+k+')'} isAnimationActive={false}/>)}
          </AreaChart>
        </ResponsiveContainer>}
        </div>
      </Card>
      <Card className="usage"><h2>流量概览</h2>
        <div className="donut" style={{background:'conic-gradient(var(--blue) '+pct+'%,var(--line) 0)'}}><div><strong>{pct}%</strong>今日占本月</div></div>
        <div className="fact"><span>本月</span><b>{bytes(d.month)}</b></div>
        <div className="fact"><span>累计</span><b>{bytes(d.total)}</b></div>
        <div className="fact"><span>运行时间</span><b>{Math.floor(d.uptime/3600)} 小时 {Math.floor(d.uptime%3600/60)} 分</b></div>
      </Card>
      <Card className="ranking"><div className="row between"><h2>用量排行</h2><Button variant="ghost" size="sm" onPress={()=>go('devices')}>设备管理 →</Button></div>
        {!top.length&&<div className="quiet">连接设备后开始统计</div>}
        {top.map((x,i)=><div className="user-row" key={x.MAC}><span>{i+1}</span><div>{x.Note||x.Name||x.MAC}<div><i style={{width:100*x.n/Math.max(1,top[0].n)+'%'}}/></div></div><b>{bytes(x.n)}</b></div>)}
        <small>今日拦截包 {d.blocked}　黑名单拦截包 {d.blackHits}</small>
      </Card>
      <Card className="queue"><div className="row between"><h2>待办审批</h2><Chip size="sm" variant="soft">{requests.length} 项</Chip></div>
        {!requests.length&&<div className="quiet"><CheckCheck size={24}/>已处理全部申请</div>}
        {requests.slice(0,5).map(r=><div className="request" key={r.ID} data-id={r.ID}><strong>{r.Name||'匿名访客'}</strong>
          <p>{r.Reason||'未填写理由'}</p><small>{r.MAC} · {new Date(1000*r.Created).toLocaleString('zh-CN')}</small>
          <div className="row">{['allow','deny'].map((k,i)=><button key={k} data-action={k+'-request'} className={i?'danger':'primary'} onClick={e=>decide(k+'-request',e.currentTarget)}>{i?'拒绝':'同意上网'}</button>)}</div></div>)}
        <Button size="sm" variant="secondary" onPress={()=>go('approvals')}>进入审批中心</Button>
      </Card>
    </div>
  </div>
}
let side:Root|undefined,board:Root|undefined
export function unmountDashboard(){board?.unmount();board=undefined}
export function reset(){unmountDashboard();side?.unmount();side=undefined}
export function navigation(props:NavProps){
  document.body.classList.toggle('folded',read('folded')==='1')
  side=createRoot(document.getElementById('sidebar')!)
  flushSync(()=>side!.render(<Sidebar {...props}/>))
}
export function dashboard(props:OverviewProps){
  if(!board) {
    const mount=document.createElement('div')
    document.getElementById('view')!.replaceChildren(mount)
    board=createRoot(mount)
  }
  flushSync(()=>board!.render(<Overview {...props}/>))
}
