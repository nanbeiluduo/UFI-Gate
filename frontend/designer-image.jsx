import React,{useState,useEffect,useRef} from 'react'
import {Upload,Crop,X} from 'lucide-react'

export const ratios = ['auto','1:1','4:3','3:2','16:9','3:1','5:2','9:16']
const clamp = n => Math.max(0, Math.min(100,n))
function cropBox(img,ratio,{zoom,x,y}) {
  const {naturalWidth:w,naturalHeight:h} = img
  const [a,b] = ratio.split(':').map(Number)
  const aspect = a/b || w/h
  const sw = Math.min(w,h*aspect)/zoom, sh = sw/aspect
  return {sw,sh,sx:(w-sw)*x/100,sy:(h-sh)*y/100,w,h}
}
function draw(canvas,img,box,max) {
  const {sw,sh,sx,sy} = box
  const scale = Math.min(1,max/Math.max(sw,sh))
  canvas.width = Math.max(1,Math.round(sw*scale))
  canvas.height = Math.max(1,Math.round(sh*scale))
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(img,sx,sy,sw,sh,0,0,canvas.width,canvas.height)
}
function encode(img,box,logo) {
  const c = document.createElement('canvas')
  const limit = logo ? 32768 : 262144
  for(let max=logo?512:1920; max>=64; max=Math.floor(max*.8)) {
    draw(c,img,box,max)
    const png = c.toDataURL('image/png')
    if(png.length < limit*4/3) return png
    if(logo) continue
    const ctx = c.getContext('2d')
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#fff'
    ctx.fillRect(0,0,c.width,c.height)
    for(const quality of [.91,.8,.68]) {
      const jpg = c.toDataURL('image/jpeg',quality)
      if(jpg.length < limit*4/3) return jpg
    }
  }
  throw Error('图片压缩失败，请缩小裁切范围')
}
function Cropper({source,logo,ratio:initial,done,close}) {
  const ref = useRef(), canvas = useRef(), drag = useRef()
  const [img,setImg] = useState(), [ratio,setRatio] = useState(logo?'1:1':initial || 'auto')
  const [pos,setPos] = useState({x:50,y:50,zoom:1}), [error,setError] = useState('')
  useEffect(()=>{
    ref.current.showModal()
    const im = new Image()
    const local = typeof source !== 'string'
    im.onload = () => {
      if(im.naturalHeight*im.naturalWidth > 40000000) setError('请先将图片缩小至 4000 万像素以内')
      else setImg(im)
    }
    im.onerror = () => setError('图片解码失败，请更换图片')
    im.src = local ? URL.createObjectURL(source) : source
    return () => { if(local) URL.revokeObjectURL(im.src) }
  },[source])
  useEffect(()=>{if(img) draw(canvas.current,img,cropBox(img,ratio,pos),900)},[img,ratio,pos])
  function move(e) {
    if(!drag.current || !img || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const {start,px,py} = drag.current, {sw,sh,w,h} = cropBox(img,ratio,start)
    setPos({...start,x:clamp(start.x-(e.clientX-px)*100*sw/Math.max(1,w-sw)/canvas.current.clientWidth),
      y:clamp(start.y-(e.clientY-py)*100*sh/Math.max(1,h-sh)/canvas.current.clientHeight)})
  }
  return <dialog className="cropper" ref={ref} onCancel={close}>
    <div className="bar"><h2>裁切图片</h2><button aria-label="关闭裁切" onClick={close}><X/></button></div>
    <p>拖动图片调整位置，保存时自动压缩为静态图片。</p>
    <div className="cut"><canvas ref={canvas} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);drag.current={px:e.clientX,py:e.clientY,start:pos}}} onPointerMove={move}/></div>
    {!logo && <label>裁切比例<select value={ratio} onChange={e=>setRatio(e.target.value)}>{ratios.map(r=><option key={r} value={r}>{r==='auto'?'原比例':r}</option>)}</select></label>}
    {Object.entries({zoom:'缩放',x:'水平位置',y:'垂直位置'}).map(([key,label])=>
      <label key={key}>{label}<input type="range" min={key==='zoom'?1:0} max={key==='zoom'?5:100} step={key==='zoom'?.05:1} value={pos[key]} onChange={e=>setPos({...pos,[key]:+e.target.value})}/></label>)}
    {error && <p role="alert">{error}</p>}
    <button className="solid" disabled={!img} onClick={()=>{try{done(encode(img,cropBox(img,ratio,pos),logo),ratio)}catch(e){setError(e.message)}}}>应用裁切</button>
  </dialog>
}
export function ImageField({label,src,ratio,logo,onChange}) {
  const [source,setSource] = useState(), [error,setError] = useState('')
  return <div className="image-field">
    {src && <img alt={label} src={src}/>}
    <label><Upload/>上传{label}<input hidden type="file" aria-label={'上传'+label} accept="image/png,image/jpeg,image/gif,image/webp"
      onChange={e=>{
        const file=e.target.files[0]
        e.target.value=''
        if(!file) return
        if(!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return setError('请选择 PNG、JPEG、GIF 或 WebP 图片')
        setError(''); setSource(file)
      }}/></label>
    {src && <><button title={'重新裁切'+label} onClick={()=>setSource(src)}><Crop/></button><button title={'移除'+label} onClick={()=>onChange('',ratio)}><X/></button></>}
    {error && <p role="alert">{error}</p>}
    {source && <Cropper source={source} logo={logo} ratio={ratio} close={()=>setSource(null)} done={(data,r)=>{onChange(data,r);setSource(null)}}/>}
  </div>
}
