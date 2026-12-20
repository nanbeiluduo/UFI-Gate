import React,{useRef,useState,useLayoutEffect} from 'react'
import {useDraggable,useDroppable} from '@dnd-kit/react'
import {LockKeyhole,GripVertical} from 'lucide-react'
import {kinds} from './designer-library'
import '../backend/web/portal.js'
import html from '../backend/web/portal.html?raw'

const frameHTML = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
export function Tile({kind,add}) {
  const {ref} = useDraggable({id:'add-'+kind})
  const [name,Icon] = kinds[kind]
  return <button ref={ref} data-kind={kind} className="tile" onClick={()=>add(kind)}><Icon/>{name}</button>
}
function Slot({zone,i}) {
  const {isDropTarget,ref} = useDroppable({id:'slot-'+zone+'-'+i})
  return <div ref={ref} data-drop={zone+'-'+i} className={'slot '+(isDropTarget?'hot':'')}><i/></div>
}
function Item({zone,i,b,data,select,active}) {
  const {ref,handleRef} = useDraggable({id:'move-'+zone+'-'+i})
  const content = useRef()
  useLayoutEffect(()=>window.UFITheme.render([b],content.current,data,true),[b,data])
  const pick = ()=>select({zone,index:i})
  return <div ref={ref} className={'pt-item '+(active?'picked':'')} onClick={pick}>
    <button className="grip" ref={handleRef} aria-label={'移动'+kinds[b.type][0]}><GripVertical/></button>
    {b.notice && (b.notice.disabled || b.notice.mode==='popup') && <small>{b.notice.disabled?'已停用':'弹窗公告'}</small>}
    <div ref={content} role="button" tabIndex={0} aria-label={'编辑'+kinds[b.type][0]} onKeyDown={e=>{if(e.key==='Enter')pick()}}/>
  </div>
}
function Preview({theme,page,data,dark,authOnly}) {
  const ref = useRef()
  const [doc,setDoc] = useState()
  useLayoutEffect(()=>{
    if(!doc) return
    doc.documentElement.dataset.theme = dark?'dark':'light'
    const t = window.UFITheme
    const preview = authOnly ? {...theme,pages:t.fresh().pages,shared:[]} : theme
    const notices = t.mount(doc,preview,page,data)
    window.ufiStartPortal(doc,data)
    doc.querySelectorAll('a').forEach(a=>a.removeAttribute('href'))
    const modes = doc.querySelector('.guest-modes')
    modes.textContent = dark?'☾':'☀'
    if(authOnly) {
      const shell = doc.querySelector('.auth-shell')
      Object.assign(shell.style,{minHeight:'0',padding:'0'})
      doc.body.style.background='transparent'
      doc.body.style.overflow='hidden'
      const watcher = new ResizeObserver(()=>{if(ref.current) ref.current.style.height=Math.ceil(shell.getBoundingClientRect().height)+'px'})
      watcher.observe(shell)
      return ()=>watcher.disconnect()
    }
    let cancelled=false
    async function show() {
      for(const b of notices) {
        if(cancelled) break
        await t.popup(b,data,doc,true)
      }
    }
    show()
    return ()=>{cancelled=true;doc.querySelector('dialog')?.close()}
  },[doc,theme,page,data,dark,authOnly])
  return <iframe tabIndex={authOnly?-1:0} ref={ref} title={authOnly?'系统认证区':'访客预览'} sandbox="allow-same-origin" srcDoc={frameHTML}
    onLoad={e=>setDoc(e.target.contentDocument)}/>
}
export function Canvas({theme,page,data,dark,width,preview,lists,select,selected,drag}) {
  const stage = useRef(), canvas = useRef()
  const [available,setAvailable] = useState(width)
  useLayoutEffect(()=>{
    const observer = new ResizeObserver(([entry])=>setAvailable(entry.contentRect.width))
    observer.observe(stage.current)
    return ()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{
    if(canvas.current) window.UFITheme.style(canvas.current,theme)
  },[theme,preview])
  const scale = Math.min(1,available/width)
  // Keep each drop target mounted when it changes between the last slot
  // and the slot preceding an item, including on undo and redo.
  const group = zone=><div className="pt-stack" key={zone}>
    {[...lists[zone],null].map((b,i)=><React.Fragment key={i}>
      <Slot zone={zone} i={i}/>
      {b && <Item {...{zone,i,b,data,select}} active={selected?.zone===zone && selected.index===i}/>}
    </React.Fragment>)}
  </div>
  return <div ref={stage} className={'stage '+(drag?'dragging':'')}>
    <div className="paper" style={{width,zoom:scale}}>
      {preview ? <div className="full-frame" style={{height:Math.max(640,Math.round((stage.current?.clientHeight-48 || 720)/scale))}}>
        <Preview {...{theme,page,data,dark}}/>
      </div> : <div className="pt-canvas pt-active" ref={canvas}>
        {group('before')}
        <div className="pt-protected" onClick={()=>select(null)}>
          <small><LockKeyhole/>系统认证区</small>
          <Preview {...{theme,page,data,dark}} authOnly/>
        </div>
        {group('after')}
        <div className="common-label">全局页脚</div>
        {group('shared')}
      </div>}
    </div>
  </div>
}
