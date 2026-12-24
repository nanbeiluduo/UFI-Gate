import React,{useState,useMemo,useEffect,useRef} from 'react'
import {DragDropProvider,DragOverlay} from '@dnd-kit/react'
import {Wifi,LayoutGrid,PanelsTopLeft,Undo2,Redo2,Eye,X,Smartphone,Tablet,Monitor,Sun,Moon,Search,Check,Ellipsis,ArrowLeft,Save,SlidersHorizontal,Send} from 'lucide-react'
import {kinds,templates,palettes,template,block,rule,sample} from './designer-library'
import {Canvas,Tile} from './designer-canvas'
import {Select,Properties} from './designer-properties'
import './designer.css'

const {Button,createRoot} = window.UfiWorkspace
const zones = {before:'认证区上方',after:'认证区下方',shared:'全局页脚'}
let root,host,session
function normalize(theme) {
  const t = window.UFITheme.fresh()
  if(!theme) return t
  for(const k of Object.keys(t.pages)) {
    const p = theme.pages[k]
    t.pages[k] = {before:p.before||[],after:p.after||[]}
  }
  return {...theme,schema:2,pages:t.pages,shared:theme.shared||[]}
}
function Controller({store,config,api,back}) {
  const T = window.UFITheme
  const [theme,setTheme] = useState(()=>session?.theme || normalize(store.draft || store.published))
  const [revision,setRevision] = useState(session?.revision ?? store.revision)
  const [page,setPage] = useState('login'), [zone,setZone] = useState('before')
  const [selected,select] = useState(null), [width,setWidth] = useState(390)
  const [dark,setDark] = useState(document.documentElement.dataset.theme==='dark')
  const [preview,setPreview] = useState(false), [tab,setTab] = useState('canvas')
  const [filter,search] = useState(''), [drag,setDrag] = useState(false)
  const [status,say] = useState(session?'已恢复本次未保存的修改':''), [busy,setBusy] = useState(false)
  const [dirty,setDirty] = useState(!!session)
  const history = useRef({past:[],future:[]}).current
  const menu = useRef(), upload = useRef(), panel=useRef()
  const [example,setExample] = useState('default')
  const data = useMemo(()=>{
    const value=sample(config,page)
    if(page==='restricted'&&example==='quiz') value.quiz={Text:'一周有几天？',Done:1,Total:3,Options:['六天','七天','八天']}
    if(page==='restricted'&&example==='penalty') value.guard={Until:Math.floor(Date.now()/1000)+600}
    return value
  },[page,config,example])
  const p = theme.pages[page]
  const lists = {...p,shared:theme.shared}
  const parent = selected && lists[selected.zone][selected.index]
  const nested = selected?.child != null
  const b = nested ? parent?.children?.[selected.child] : parent
  const current = selected && (nested ? parent.children : lists[selected.zone])
  const idx = nested ? selected.child : selected?.index
  useEffect(()=>{
    session = dirty ? {theme,revision} : null
    function warn(e){if(dirty){e.preventDefault();e.returnValue=''}}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[theme,dirty,revision])
  function commit(next,selection=selected) {
    if(busy) return
    history.past.push({theme,selected,page})
    if(history.past.length>40) history.past.shift()
    history.future.length=0
    setTheme(next); select(selection);setDirty(true);say('')
  }
  function travel(from,to) {
    if(!from.length||busy) return
    to.push({theme,selected,page})
    const value = from.pop()
    setTheme(value.theme);setPage(value.page);select(value.selected);setDirty(true);say('')
  }
  useEffect(()=>{
    function keys(e) {
      if(e.target.closest('input,select,textarea,dialog') || document.querySelector('dialog[open]')) return
      if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z'){
        e.preventDefault()
        if(e.shiftKey) travel(history.future,history.past)
        else travel(history.past,history.future)
      }
      if(e.key==='Escape') {setPreview(false);setTab('canvas');menu.current.open=false}
    }
    window.addEventListener('keydown',keys)
    return ()=>window.removeEventListener('keydown',keys)
  })
  function apply(next,selection) {
    const {shared,...local} = next
    commit({...theme,shared,pages:{...theme.pages,[page]:local}},selection)
  }
  function pick(sel) {
    select(sel)
    if(sel) {setZone(sel.zone);setTab('props')}
    if(panel.current) panel.current.scrollTop=0
  }
  function insert(item,dest=zone,index=lists[dest].length,source,old) {
    const next = {before:[...p.before],after:[...p.after],shared:[...theme.shared]}
    if(source) {
      item = next[source].splice(old,1)[0]
      if(source===dest && old<index) index--
    }
    next[dest].splice(index,0,item)
    const target={zone:dest,index}
    apply(next,target);pick(target)
  }
  function drop(event) {
    setDrag(false)
    const {source,target}=event.operation
    if(event.canceled||!source||!target) return
    const [method,name,old] = String(source.id).split('-')
    const [,dest,index] = String(target.id).split('-')
    if(method==='add') insert(block(name),dest,+index)
    else insert(null,dest,+index,name,+old)
  }
  function replace(items,selection) {
    const next=lists[selected.zone].slice()
    if(nested) next[selected.index]={...parent,children:items}
    apply({...lists,[selected.zone]:nested?next:items},selection)
  }
  function change(patch) {
    const items=current.slice()
    items[idx]={...b,...patch}
    replace(items,selected)
  }
  function action(op) {
    const items=current.slice()
    let pos=idx
    if(op==='删除') {
      items.splice(idx,1)
      replace(items,nested?{...selected,child:null}:null)
      return
    }
    if(op==='复制') {
      const copy={...b}
      if(copy.notice) copy.notice={...b.notice,id:rule().id}
      items.splice(++pos,0,copy)
    } else {
      pos+=op==='上移'?-1:1
      if(pos<0||pos>=items.length) return
      items.splice(pos,0,items.splice(idx,1)[0])
    }
    replace(items,{...selected,[nested?'child':'index']:pos})
  }
  async function persist(action,imported) {
    menu.current.open=false
    const messages = {publish:'将当前主题发布到访客页？',rollback:'恢复上一次发布的主题？',reset:'恢复系统默认访客页面？已保存的草稿会保留。'}
    if(messages[action] && !await window.ufiAdminUI.confirm(messages[action])) return
    setBusy(true);say('正在保存…')
    try {
      const s=await api('portal-theme',{action,theme:['save','publish'].includes(action)?(imported??theme):undefined,revision})
      setRevision(s.revision)
      setDirty(false);select(null)
      setTheme(normalize(action==='save'?s.draft:s.published))
      history.past.length=history.future.length=0
      say(imported?'主题已导入并保存为草稿':action==='save'?'草稿已保存':'操作成功')
    } catch(e){say(e.message)}
    finally {setBusy(false)}
  }
  function download(){
    menu.current.open=false
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([JSON.stringify(theme)],{type:'application/json'}))
    link.download='UFI-Gate-theme.json'; link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  function togglePreview() {
    setPreview(!preview);setTab('canvas')
  }
  const visible=Object.keys(kinds).filter(k=>kinds[k][0].includes(filter.trim())||k.includes(filter.trim().toLowerCase()))
  return <DragDropProvider onDragStart={()=>setDrag(true)} onDragEnd={drop}>
    <div className="workbench" data-tab={tab} data-preview={preview} inert={busy} onClick={e=>{if(menu.current && !menu.current.contains(e.target)) menu.current.open=false}}>
      <header>
        <button title="返回管理后台" onClick={back}><ArrowLeft/></button>
        <div className="identity"><Wifi/><b>UFI-Gate</b><span>/</span> 门户设计器</div>
        <div className="pt-status" role="status">{status||(dirty?'未保存的修改':'')}</div>
        <button aria-label="撤销" title="撤销" disabled={!history.past.length} onClick={()=>travel(history.past,history.future)}><Undo2/></button>
        <button aria-label="重做" title="重做" disabled={!history.future.length} onClick={()=>travel(history.future,history.past)}><Redo2/></button>
        <details className="more" ref={menu}><summary aria-label="更多操作"><Ellipsis/></summary>
          <div>
            <button onClick={download}>导出主题</button>
            <button onClick={()=>upload.current.click()}>导入主题</button>
            <button onClick={()=>persist('rollback')}>恢复上一版</button>
            <button onClick={()=>persist('reset')}>恢复默认</button>
          </div>
        </details>
        <input ref={upload} aria-label="导入主题" type="file" hidden accept=".json" onChange={async e=>{
          const file=e.target.files[0];e.target.value=''
          if(!file)return
          try{
            const parsed=JSON.parse(await file.text())
            if(!parsed?.pages) throw Error('主题格式无效')
            if(!await window.ufiAdminUI.confirm('导入主题会覆盖当前草稿，访客页保持不变。'))return
            await persist('save',parsed)
          }catch{say('无法读取主题 JSON 文件')}
        }}/>
        <Button aria-label="预览" onPress={togglePreview}>{preview?<X/>:<Eye/>}<span>{preview?'退出预览':'预览'}</span></Button>
        <Button aria-label="保存草稿" onPress={()=>persist('save')}><Save/><span>保存草稿</span></Button>
        <Button aria-label="发布" className="solid" onPress={()=>persist('publish')}><Send/><span>发布</span></Button>
      </header>
      <aside className="library">
        <section><h2><PanelsTopLeft/>起始模板</h2>
          <div className="templates">{templates.map(([label],i)=>
            <button key={label} title="替换四个页面和页脚，可撤销" onClick={()=>{
              commit(template(i),null);setPage('login');setTab('canvas');setZone('before')
            }}><i style={{backgroundColor:palettes[i]}}>{theme.accent===palettes[i] && theme.pages.login.before?.[0]?.type==='hero' && <Check/>}</i>{label}</button>)}</div>
        </section>
        <section><h2><LayoutGrid/>模块库 <small>{visible.length}</small></h2>
          <div className="find"><Search/><input placeholder="搜索模块" value={filter} onChange={e=>search(e.target.value)}/></div>
          <Select name="插入区域" options={zones} value={zone} set={setZone}/>
          <div className="tiles">{visible.map(k=><Tile key={k} kind={k} add={type=>insert(block(type))}/>)}</div>
          <p>可点击插入，或拖到画布的蓝线。切换模板将替换全部页面，可撤销。</p>
        </section>
      </aside>
      <div className="center">
        <div className="controls">
          <Select name="页面" options={T.pages} value={page} set={v=>{setPage(v);select(null);setTab('canvas')}}/>
          {page==='restricted'&&<Select name="示例" options={{default:'普通受限',quiz:'答题解锁',penalty:'禁网处罚'}} value={example} set={setExample}/>}
          <div className="devices">{[[390,'手机',Smartphone],[768,'平板',Tablet],[1440,'电脑',Monitor]].map(([n,title,Icon])=>
            <button key={n} title={title} aria-label={title} aria-pressed={width===n} onClick={()=>setWidth(n)}><Icon/></button>)}</div>
          <input type="range" aria-label="预览宽度" min={320} max={1440} value={width} onChange={e=>setWidth(+e.target.value)}/>
          <output>{width} px</output>
          <button aria-label="切换预览明暗" onClick={()=>setDark(!dark)}>{dark?<Sun/>:<Moon/>}</button>
        </div>
        <Canvas {...{theme,page,data,width,dark,preview,lists,selected,drag}} select={pick}/>
      </div>
      <aside className="properties" ref={panel}>
        <Properties {...{theme,selected,b,change,select,action,parent}} zoneLabel={zones[selected?.zone]} update={v=>commit({...theme,...v})}
          preview={()=>{T.popup(b,data,document,true,theme)}}/>
      </aside>
      <div className="mobile-nav">{[['library','模块',LayoutGrid],['canvas','画布',PanelsTopLeft],['props','属性',SlidersHorizontal]].map(([k,v,I])=>
        <button key={k} aria-pressed={k===tab} onClick={()=>setTab(k)}><I/>{v}</button>)}</div>
    </div>
    <DragOverlay dropAnimation={null}><div className="drag-note">松开插入模块</div></DragOverlay>
  </DragDropProvider>
}
export function close(reset) {
  if(root) {
    root.unmount();host.remove();document.body.classList.remove('studio-open')
    root=host=null
  }
  if(reset) session=null
}
export function open(props) {
  close(false)
  host=document.createElement('div')
  host.id='studio'; document.body.append(host)
  document.body.classList.add('studio-open')
  root=createRoot(host)
  root.render(<Controller {...props}/>)
}
