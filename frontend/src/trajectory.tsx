import { useEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import { Activity, Crosshair, Play, RotateCcw } from 'lucide-react'
import type { Drawing, Point } from './api'

const limit = 8192
const pointColor = (speed:number) => 'hsl(' + (188 - Math.min(speed / 1400, 1) * 135) + ' 87% 66%)'

export function Pad({onDraw, disabled, compact = false, wired = false}: {onDraw: (drawing:Drawing) => void; disabled?:boolean; compact?:boolean; wired?:boolean}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const capture = useRef<{id:number; from:number; pointer:string; points:Point[]; width:number; height:number} | null>(null)
  const last = useRef<Point[]>([])
  const raf = useRef(0)
  const [display,setDisplay] = useState({count:0, speed:0, time:0})
  const [note,setNote] = useState('')
  const [drawing,setDrawing] = useState(false)
  const [hoverMode,setHoverMode] = useState(false)
  const [armed,setArmed] = useState(false)
  const [wiredArmed,setWiredArmed] = useState(false)
  const wiredReceive = useRef<(packet: [number, number, number]) => void>(()=>undefined)
  const cancelWired = useRef<()=>void>(()=>undefined)
  const hasTrace = display.count > 0

  const paint = () => {
    const element=canvas.current
    const ctx=element?.getContext('2d')
    if (!element || !ctx) return
    const ratio=Math.min(devicePixelRatio,2)
    const w=element.clientWidth, h=element.clientHeight
    const pixelWidth=Math.round(w*ratio), pixelHeight=Math.round(h*ratio)
    if (pixelWidth !== element.width || pixelHeight !== element.height) {element.width=pixelWidth;element.height=pixelHeight}
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.clearRect(0,0,w,h)
    let speed=0
    const points=capture.current?.points ?? last.current
    ctx.lineWidth=2.65;ctx.lineJoin='round';ctx.lineCap='round'
    for(let i=1;i<points.length;i++){
      const a=points[i-1], b=points[i]
      const distance=Math.hypot(b.x-a.x,b.y-a.y)
      speed=distance*1000/Math.max(1,b.t-a.t)
      ctx.strokeStyle=pointColor(speed)
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke()
      if (i%16===0 && distance>=1) {
        const angle=Math.atan2(b.y-a.y,b.x-a.x)
        ctx.beginPath()
        ctx.moveTo(b.x-7*Math.cos(angle-.6),b.y-7*Math.sin(angle-.6));ctx.lineTo(b.x,b.y)
        ctx.lineTo(b.x-7*Math.cos(angle+.6),b.y-7*Math.sin(angle+.6));ctx.stroke()
      }
    }
    if(points.length){
      const p=points[points.length-1]
      ctx.fillStyle='#d3faff';ctx.beginPath();ctx.arc(p.x,p.y,3.4,0,2*Math.PI);ctx.fill()
    }
    setDisplay({count:points.length,speed,time:points.at(-1)?.t ?? 0})
  }

  const schedule = () => {
    cancelAnimationFrame(raf.current)
    raf.current=requestAnimationFrame(paint)
  }
  useEffect(() => {
    const observer=new ResizeObserver(schedule)
    if (canvas.current) observer.observe(canvas.current)
    return () => {observer.disconnect();cancelAnimationFrame(raf.current)}
  }, [])

  function endStroke(canceled: boolean) {
    const current=capture.current
    if (!current) return
    capture.current=null
    setDrawing(false)
    setArmed(false)
    setWiredArmed(false)
    if (canceled || current.points.length < 5) {
      last.current=[]
      onDraw({points:[], pointer:current.pointer})
      setNote(canceled ? 'Stroke left the recording surface or was interrupted.' : 'Draw a longer continuous stroke.')
    } else {
      last.current=current.points
      onDraw({points:current.points,pointer:current.pointer})
    }
    schedule()
  }

  function finish(event: ReactPointer<HTMLCanvasElement>, canceled: boolean) {
    if (capture.current?.id!==event.pointerId) return
    if (!canceled) append(event, false)
    endStroke(canceled)
  }

  function append(event:ReactPointer<HTMLCanvasElement>, coalesce=true) {
    const current=capture.current
    if (!current || current.id!==event.pointerId) return
    const bounds=event.currentTarget.getBoundingClientRect()
    const native=event.nativeEvent
    const merged=coalesce ? native.getCoalescedEvents?.() : null
    for(const sample of merged?.length ? merged : [native]) {
      const x=sample.clientX-bounds.left, y=sample.clientY-bounds.top
      const t=Math.max(0,sample.timeStamp-current.from)
      if (x<0 || x>bounds.width || y<0 || y>bounds.height || t>60000 || current.points.length>=limit ||
          current.width !== event.currentTarget.clientWidth || current.height !== event.currentTarget.clientHeight) {
        finish(event,true); return
      }
      if (t<(current.points.at(-1)?.t ?? 0)) continue
      const p=sample.pressure
      current.points.push({x,y,t,...(Number.isFinite(p) ? {p} : {})})
    }
    schedule()
  }

  function beginStroke(event:ReactPointer<HTMLCanvasElement>) {
    last.current=[]
    capture.current={id:event.pointerId,from:event.nativeEvent.timeStamp,pointer:event.pointerType || 'mouse',
      points:[],width:event.currentTarget.clientWidth,height:event.currentTarget.clientHeight}
    setNote('');setDrawing(true)
    append(event,false)
  }

  function start(event:ReactPointer<HTMLCanvasElement>) {
    if (hoverMode || wiredArmed || disabled || capture.current || !event.isPrimary || event.button!==0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    beginStroke(event)
  }

  function move(event:ReactPointer<HTMLCanvasElement>) {
    if (wiredArmed) return
    if (hoverMode && armed && !disabled && !capture.current && event.isPrimary && event.pointerType!=='touch') {
      beginStroke(event)
    } else {
      append(event)
    }
  }

  wiredReceive.current = ([dx,dy])=>{
    const element=canvas.current
    if (!element || !wiredArmed || disabled || document.hidden) return
    const width=element.clientWidth, height=element.clientHeight, now=performance.now()
    if (!capture.current) {
      if (!dx && !dy) return
      last.current=[]
      capture.current={id:-1,from:now,pointer:'mouse',width,height,points:[{x:width/2,y:height/2,t:0}]}
      setDrawing(true)
      setNote('')
    }
    const current=capture.current, previous=current.points.at(-1)
    if (current.id!==-1 || !previous) return
    if (current.width!==width || current.height!==height || now-current.from>60000 || current.points.length>=limit) {
      endStroke(true);return
    }
    current.points.push({x:Math.min(width-1,Math.max(0,previous.x+dx)),
      y:Math.min(height-1,Math.max(0,previous.y+dy)),t:now-current.from})
    schedule()
  }
  cancelWired.current=()=>{
    if (capture.current?.id===-1) endStroke(true)
    setWiredArmed(false)
  }

  useEffect(()=>{
    if (!wiredArmed) return
    const socket=new WebSocket((location.protocol==='https:' ? 'wss:' : 'ws:')+'//'+location.host+'/ws/wired-pointer')
    let disposed=false, received=false
    const timeout=window.setTimeout(()=>{
      if(!received){cancelWired.current();setNote('No USB mouse reports arrived. Check the cable and sensor.')}
    },8000)
    socket.onmessage=event=>{
      if(!received){received=true;setNote('USB mouse connected. Move the wrist mouse to draw.')}
      wiredReceive.current(JSON.parse(event.data))
    }
    socket.onclose=()=>{
      if(!disposed){cancelWired.current();setNote('Wired mouse connection ended.')}
    }
    const blur=()=>cancelWired.current()
    window.addEventListener('blur',blur)
    return ()=>{disposed=true;clearTimeout(timeout);socket.close();window.removeEventListener('blur',blur)}
  },[wiredArmed])

  useEffect(()=>{
    if ((!hoverMode || !armed) && !wiredArmed) return
    const keyboard=(event:KeyboardEvent)=>{
      if(event.key==='Escape') {
        event.preventDefault();setArmed(false);setWiredArmed(false);endStroke(true)
      } else if(event.key==='Enter' && capture.current) {
        event.preventDefault();endStroke(false)
      }
    }
    window.addEventListener('keydown',keyboard)
    return ()=>window.removeEventListener('keydown',keyboard)
  },[hoverMode,armed,wiredArmed,onDraw])

  return <div className="pad-wrap">
    <div className="pad-mode action-row">
      <label className="checkbox"><input type="checkbox" checked={hoverMode} disabled={drawing || disabled || wiredArmed}
        onChange={event=>{setHoverMode(event.target.checked);setArmed(false);setNote('')}}/> Hover to draw (air mouse)</label>
      {hoverMode && <button type="button" className="button secondary" disabled={disabled || wiredArmed}
        onClick={()=>{if(armed){setArmed(false);endStroke(false)}else{setNote('');setArmed(true)}}}>
        {drawing ? 'Finish hover stroke' : armed ? 'Disarm hover drawing' : 'Arm hover drawing'}
      </button>}
      {wired && <button type="button" className="button secondary" disabled={disabled || (drawing && !wiredArmed)}
        onClick={()=>{if(wiredArmed){setWiredArmed(false);endStroke(false)}else{setArmed(false);setNote('');setWiredArmed(true)}}}>
        {wiredArmed ? 'Finish wired stroke' : 'Arm wired drawing'}
      </button>}
    </div>
    <div className={'drawing-surface '+(compact ? 'compact' : '')+' '+(drawing ? 'drawing' : '')}>
      <div className="pad-corner tl"/><div className="pad-corner tr"/><div className="pad-corner bl"/><div className="pad-corner br"/>
      {!hasTrace && <div className="pad-hint"><Crosshair size={35} strokeWidth={1.15}/><strong>Draw inside this area</strong><small>{wiredArmed ? 'Move the wrist mouse. Press Enter to finish or Escape to cancel.' : hoverMode ? (armed ? 'Move inside the canvas to start.' : 'Arm hover drawing to start.') : 'Press, draw a continuous gesture, then release.'}</small></div>}
      <canvas ref={canvas} onPointerDown={start} onPointerMove={move} onPointerUp={e=>{if(!hoverMode)finish(e,false)}}
        onPointerLeave={()=>{if(hoverMode && !wiredArmed && capture.current)endStroke(false)}}
        onPointerCancel={e=>finish(e,true)} onLostPointerCapture={e=>finish(e,true)}
        aria-label={hoverMode ? 'Gesture drawing canvas. Move inside once hover drawing is armed.' : 'Gesture drawing canvas. Press and drag a pointer inside the canvas.'} role="img"/>
    </div>
    {hoverMode && <p className="panel-note hover-help">Use Tab and Enter to arm. Press Enter or leave the canvas to finish. Press Escape to cancel.</p>}
    <div className="pad-telemetry"><span><Activity size={14}/>{display.count} POINTS</span><span>{Math.round(display.time)} MS</span>
      {!compact && <span>{Math.round(display.speed)} PX/S</span>}
      {hasTrace && !drawing && <button className="text-button" onClick={()=>{last.current=[];setNote('');schedule();onDraw({points:[],pointer:'mouse'})}}><RotateCcw size={14}/> Clear trace</button>}
    </div>
    {note && <div className="drawing-note" role="status">{note}</div>}
  </div>
}

export function Trajectory({points, alternatives = [], replay = false}: {points:Point[]; alternatives?:Point[][]; replay?:boolean}) {
  const [elapsed,setElapsed]=useState(Infinity)
  const frame=useRef(0)
  useEffect(()=>{setElapsed(Infinity);return()=> cancelAnimationFrame(frame.current)},[points])
  const flat=[points,...alternatives].flat()
  const minX=Math.min(...flat.map(p=>p.x)), minY=Math.min(...flat.map(p=>p.y))
  const w=Math.max(1,Math.max(...flat.map(p=>p.x))-minX), h=Math.max(1,Math.max(...flat.map(p=>p.y))-minY)
  const scale=Math.min(306/w,150/h)
  const pos=(p:Point)=>[(p.x-minX)*scale+(350-w*scale)/2,(p.y-minY)*scale+(185-h*scale)/2]
  const trace=(segment:Point[])=>segment.map(p=>pos(p).join(',')).join(' ')
  const visible=points.filter(p=>p.t<=elapsed)
  const end=visible.at(-1)
  const startReplay=()=>{
    cancelAnimationFrame(frame.current)
    const start=performance.now()
    const tick=(time:number)=>{
      const ms=time-start
      setElapsed(ms)
      if(ms<(points.at(-1)?.t ?? 0)) frame.current=requestAnimationFrame(tick)
      else setElapsed(Infinity)
    }
    frame.current=requestAnimationFrame(tick)
  }
  return <div><div className="trace-preview"><svg viewBox="0 0 350 185" role="img" aria-label={alternatives.length ? 'Original and augmented trajectories' : 'Recorded gesture trajectory'}>
    {alternatives.map((variant,i)=><polyline key={i} points={trace(variant)} stroke={['#a7f3c6','#f0ba6e','#9aaec4'][i%3]} strokeDasharray="4 4" fill="none" opacity=".66"/>)}
    {visible.map((point,i)=>{
      if(i===0)return null
      const a=pos(visible[i-1]), b=pos(point)
      const speed=Math.hypot(point.x-visible[i-1].x,point.y-visible[i-1].y)*1000/Math.max(1,point.t-visible[i-1].t)
      return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={pointColor(speed)} strokeWidth="2" strokeLinecap="round"/>
    })}
    {end && <circle cx={pos(end)[0]} cy={pos(end)[1]} r="3.5" fill="#d3faff"/>}
  </svg></div>{replay && <button className="button secondary" onClick={startReplay}><Play size={14}/> Replay recording</button>}</div>
}
