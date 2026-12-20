import React,{useLayoutEffect,useRef} from 'react'
import {ArrowUp,ArrowDown,Trash2,Copy,Check,SlidersHorizontal,ChevronLeft,LockKeyhole,Plus,ChevronRight,ChevronDown,CalendarClock,AlignLeft,Layers,Image as Picture} from 'lucide-react'
import {ImageField,ratios} from './designer-image'
import {kinds,variants,textures,palettes,rule,block} from './designer-library'

export function Select({name,options,value,set}) {
  return <label>{name}<select aria-label={name} value={value} onChange={e=>set(e.target.value)}>
    {Object.entries(options).map(([k,v])=><option key={k} value={k}>{v}</option>)}
  </select></label>
}
function Slider({label,value,set,min,max,unit=' px'}) {
  return <label><span className="bar">{label}<output>{value}{unit}</output></span>
    <input aria-label={label} type="range" value={value} min={min} max={max} onChange={e=>set(+e.target.value)}/></label>
}
function PropertyGroup({icon:Icon,title,meta,expanded=false,children}) {
  return <details className="property-group" open={expanded}>
    <summary><Icon/><span>{title}</span>{meta!=null && <small>{meta}</small>}<ChevronDown className="fold"/></summary>
    <div className="group-content">{children}</div>
  </details>
}

function NoticeSettings({b,change,preview}) {
  const n = b.notice || {mode:'banner'}
  const patch = v=>change({notice:{...(b.notice||rule()),...v}})
  const days = n.days || []
  return <>
    <label className="bar">启用公告<input type="checkbox" checked={!n.disabled} onChange={e=>patch({disabled:!e.target.checked})}/></label>
    <Select name="公告形式" value={n.mode} set={mode=>patch({mode})} options={{banner:'横幅公告',popup:'弹窗公告'}}/>
    {n.mode==='popup' && <>
      <Select name="弹出频率" value={n.daily?'limit':'visit'} options={{visit:'每次访问',limit:'每台设备每日限次'}} set={k=>patch({daily:k==='limit'?1:0})}/>
      {!!n.daily && <label>每日最多次数<input type="number" min="1" max="100" value={n.daily} onChange={e=>patch({daily:Math.min(100,Math.max(1,Math.floor(+e.target.value)))})}/></label>}
      <label>确认按钮文字<input placeholder="我已知道" maxLength={32} value={n.button || ''} onChange={e=>patch({button:e.target.value})}/></label>
      <label>强制阅读秒数<input type="number" min="0" max="300" value={n.seconds || 0} onChange={e=>patch({seconds:Math.min(300,Math.max(0,Math.floor(+e.target.value)))})}/></label>
      <button className="outline" onClick={preview}>预览弹窗</button>
    </>}
    <PropertyGroup icon={CalendarClock} title="定时与周期" meta="UTC+8">
      <p>留空表示不限。跨夜时段按起始日计算。</p>
      {Object.entries({start:'开始时间',end:'结束时间',from:'每日起始',to:'每日截止'}).map(([k,label])=>
        <label key={k}>{label}<input type={k==='start'||k==='end'?'datetime-local':'time'} value={n[k]||''} onChange={e=>patch({[k]:e.target.value})}/></label>)}
      <div className="week">{[1,2,3,4,5,6,0].map(d=><button aria-pressed={days.includes(d)} key={d}
        onClick={()=>patch({days:days.includes(d)?days.filter(x=>x!==d):[...days,d]})}>{'日一二三四五六'[d]}</button>)}</div>
    </PropertyGroup>
  </>
}
function Fields({b,change,preview}) {
  const k = b.type
  if(['divider','space','container'].includes(k)) return null
  return <>
    {k==='hero' && <>
      <Select name="横幅模板" options={variants} value={b.variant||'wave'} set={variant=>change({variant})}/>
      <ImageField label="横幅图片" src={b.image} ratio={b.ratio} onChange={(image,ratio)=>change({image,ratio})}/>
      <ImageField logo label="Logo" src={b.logo} onChange={logo=>change({logo})}/>
    </>}
    {k==='image' && <>
      <ImageField label="图片" src={b.image} ratio={b.ratio} onChange={(image,ratio)=>change({image,ratio})}/>
      <Slider label="图片宽度" unit="%" value={b.width||100} min={10} max={100} set={width=>change({width})}/>
    </>}
    {['image','hero'].includes(k) && <Select name="展示比例" options={Object.fromEntries(ratios.map(r=>[r,r==='auto'?'原比例':r]))} value={b.ratio||'auto'} set={ratio=>change({ratio})}/>}
    <label>{k==='image'?'替代文字':k==='notice'?'公告标题':'显示文字'}<textarea rows={2} maxLength={500} aria-label="文字" value={b.text||''} onChange={e=>change({text:e.target.value})}/></label>
    {kinds[k][3] && <label>{({faq:'答案',hero:'副标题',pair:'右栏'})[k]}<textarea rows={2} maxLength={500} value={b.detail||''} onChange={e=>change({detail:e.target.value})}/></label>}
    {k==='button' && <label>链接地址<input type="url" maxLength={2048} placeholder="https://" value={b.url||''} onChange={e=>change({url:e.target.value})}/></label>}
    {k==='notice' && <NoticeSettings {...{b,change,preview}}/>}
    <PropertyGroup icon={AlignLeft} title={k==='image'?'对齐方式':'对齐与文字样式'}>
      <Select name="对齐" options={{left:'左对齐',center:'居中',right:'右对齐'}} value={b.align||'left'} set={align=>change({align})}/>
      {k!=='image' && <>
        <label className="bar">文字颜色<input type="color" value={b.color||'#172033'} onChange={e=>change({color:e.target.value})}/></label>
        <Slider label="字号" value={b.size||(k==='hero'?22:15)} min={14} max={40} set={size=>change({size})}/>
        <button onClick={()=>change({color:'',size:0})}>恢复默认样式</button>
      </>}
    </PropertyGroup>
  </>
}
export function Properties({theme,update,selected,b,change,select,action,preview,parent,zoneLabel}) {
  const nested = selected?.child != null
  const section = useRef(null)
  const previous = useRef(null)
  useLayoutEffect(()=>{
    const old = previous.current
    previous.current = selected
    if (!section.current) return
    if (nested) {
      section.current.parentElement.scrollTop = 0
      section.current.querySelector('.module-title')?.focus({preventScroll:true})
    } else if (old?.child != null && old.zone===selected.zone && old.index===selected.index) {
      const target = section.current.querySelectorAll('.child')[old.child] || section.current.querySelector('.child-add button')
      target?.scrollIntoView({block:'center'})
      target?.focus({preventScroll:true})
    }
  },[selected,nested])
  const addChild = type => {
    const children = [...(b.children || []),block(type)]
    change({children,...(b.type==='notice'&&!b.notice?{notice:rule()}:{})})
    select({...selected,child:children.length-1})
  }
  const Icon = b && kinds[b.type][1]
  return <>
    {!nested && <section>
      <h2><SlidersHorizontal/>页面样式</h2>
      <p>强调色</p><div className="bar swatches">{palettes.map(color=>
        <button key={color} aria-label={color} style={{background:color}} onClick={()=>update({accent:color})}>{theme.accent===color && <Check/>}</button>)}
        <input type="color" aria-label="自定义强调色" value={theme.accent} onChange={e=>update({accent:e.target.value})}/>
      </div>
      <Slider label="卡片圆角" value={theme.radius} min={0} max={32} set={radius=>update({radius})}/>
      <PropertyGroup icon={Picture} title="页面背景">
        <label className="bar">底色<input type="color" value={theme.background} onChange={e=>update({background:e.target.value})}/></label>
        <Select name="内置图纹" options={textures} value={theme.pattern||'plain'} set={pattern=>update({pattern,backdrop:''})}/>
        <ImageField label="背景图" src={theme.backdrop} onChange={backdrop=>update({backdrop})}/>
        {theme.backdrop && <p>选择内置图纹会替换背景图。</p>}
      </PropertyGroup>
    </section>}
    {b && <section className="module-settings" ref={section}>
      <div className="module-title" tabIndex={-1}>
        {nested && <button className="parent-link" aria-label={'返回'+kinds[parent.type][0]} onClick={()=>select({...selected,child:null})}>
          <ChevronLeft/>{kinds[parent.type][0]}<ChevronRight/>{parent.type==='notice'?'图文内容':'子模块'}
        </button>}
        <h2><Icon/>{kinds[b.type][0]}<small>{nested?'子模块 '+(selected.child+1)+' / '+parent.children.length:zoneLabel}</small></h2>
      </div>
      <Fields {...{b,change,preview}}/>
      {['container','notice'].includes(b.type) && <PropertyGroup icon={Layers} title={b.type==='notice'?'图文内容':'容器内容'} meta={b.children?.length||0} expanded>
        {!!b.children?.length && <ol className="child-list">{b.children.map((item,i)=>{
          const [label,ChildIcon] = kinds[item.type]
          return <li key={i}><button className="child" onClick={()=>select({...selected,child:i})}>
            <ChildIcon/><span><strong>{label}</strong>{item.text && <small>{item.text}</small>}</span><ChevronRight/>
          </button></li>
        })}</ol>}
        <div className="add-label">添加子模块</div>
        <div className="child-add">{['text','image','title','button','usage','quota'].map(k=>
          <button key={k} onClick={()=>addChild(k)}><Plus/>{kinds[k][0]}</button>)}</div>
        <select aria-label="更多子模块" value="" onChange={e=>addChild(e.target.value)}>
          <option value="" disabled>更多子模块…</option>
          {Object.entries(kinds).filter(([k])=>!['notice','container'].includes(k)).map(([k,[name]])=><option key={k} value={k}>{name}</option>)}
        </select>
      </PropertyGroup>}
      <div className="bar actions">{[['上移',ArrowUp],['下移',ArrowDown],['复制',Copy],['删除',Trash2]].map(([name,I])=>
        <button key={name} aria-label={name} title={name} onClick={()=>action(name)}><I/></button>)}</div>
    </section>}
    <div className="lock"><LockKeyhole/><div>认证区已锁定<p>登录方式、验证按钮和管理员入口由系统提供，可在上下方添加内容。</p></div></div>
  </>
}
