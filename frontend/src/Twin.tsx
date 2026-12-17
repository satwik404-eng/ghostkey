import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { Box, Play, RotateCcw, Waves } from 'lucide-react'
import { api, num, useRemote, useSocket, type Dataset, type IMU, type Recording, type Status } from './api'
import type { Pose } from './TwinScene'
import { Heading, Notice, Panel, Pill, stop } from './ui'

const Scene=lazy(()=>import('./TwinScene'))
const initial={pitch:0,roll:0,yaw:-12}

export default function Twin({status}: {status?:Status}) {
  const [sim,setSim]=useState<Pose>(initial)
  const [live,setLive]=useState<IMU>()
  const [selected,setSelected]=useState('')
  const [error,setError]=useState('')
  const raf=useRef(0)
  const data=useRemote<Dataset>('/dataset')
  const connected=useSocket<IMU & {type:string}>('imu', update=>{if(update.type==='imu')setLive(update)})
  const imu=(connected ? live : undefined) ?? status?.imu
  const physical=imu?.connected && imu.mode==='sensor'
  const frame=physical ? imu.frame : null
  const pose=frame ? {pitch:frame.pitch,roll:frame.roll,yaw:0} : physical ? initial : sim
  useEffect(()=>()=>cancelAnimationFrame(raf.current),[])
  useEffect(()=>{if(physical)cancelAnimationFrame(raf.current)},[physical])
  function replay(){
    if(!selected) return
    setError('')
    stop(async()=>{
      const value=await api<Recording>('/samples/'+selected)
      const points=value.points
      const start=performance.now()
      let i=1
      const w=Math.max(1,...points.map(p=>Math.abs(p.x-points[0].x)))
      const h=Math.max(1,...points.map(p=>Math.abs(p.y-points[0].y)))
      const tick=(now:number)=>{
        while(i<points.length-1 && points[i].t<now-start)i++
        setSim({pitch:(points[i].y-points[0].y)/h*36,roll:(points[i].x-points[0].x)/w*37,yaw:-12})
        if(i<points.length-1)raf.current=requestAnimationFrame(tick)
      }
      cancelAnimationFrame(raf.current);raf.current=requestAnimationFrame(tick)
    },setError)
  }
  return <>
    <Heading name="Digital Twin" summary="Inspect the ESP32 and six-axis motion sensor as a live orientation model."/>
    {error && <Notice error>{error}</Notice>}
    <div className="grid-two twin-grid">
      <Panel title="Device viewport" icon={<Box size={17}/>} action={<Pill tone={physical ? 'green' : 'amber'}>{physical ? 'LIVE SENSOR' : 'SIMULATION'}</Pill>}>
        <Suspense fallback={<div className="loading">Loading device geometry…</div>}><Scene pose={pose}/></Suspense>
        <div className="twin-footer"><span>ESP32 DEV BOARD</span><span>MPU6050 IMU</span><span>{physical ? 'SENSOR ORIENTATION' : 'POINTER SIMULATION'}</span></div>
      </Panel>
      <div className="stack"><Panel title="Orientation" icon={<Waves size={17}/>}>
        <dl className="profile"><div><dt>Pitch</dt><dd>{num(pose.pitch,1)}°</dd></div><div><dt>Roll</dt><dd>{num(pose.roll,1)}°</dd></div>
          <div><dt>Yaw</dt><dd>{physical ? 'Unobservable' : num(pose.yaw,1)+'°'}</dd></div><div><dt>Link status</dt><dd>{imu?.state ?? 'Connecting'}</dd></div>
          {imu?.pointer && <div><dt>Wrist mouse</dt><dd>{{wired:'Wired USB',canvas_usb:'Wired USB canvas',awaiting_permission:'System cursor requires permission',waiting_for_wired_reports:'Waiting for USB reports'}[imu.pointer]}</dd></div>}</dl>
        {frame && <dl className="profile"><div><dt>Acceleration XYZ · g</dt><dd>{frame.accel.map(v=>num(v,2)).join(' / ')}</dd></div>
          <div><dt>Gyroscope XYZ · °/s</dt><dd>{frame.gyro.map(v=>num(v,1)).join(' / ')}</dd></div>
          <div><dt>Segmented windows</dt><dd>{imu?.windows}</dd></div></dl>}
      </Panel>
      {!physical && <Panel title="Simulation controls"><div className="form-panel">
        <p className="muted">Slider and pointer replay motion are illustrative. Sensor orientation comes from calibrated MPU6050 telemetry.</p>
        {(['pitch','roll','yaw'] as const).map(axis=><label key={axis} className="range-label"><span>{axis} <span aria-hidden="true" className="mono">{num(sim[axis],0)}°</span></span>
          <input type="range" min={-60} max={60} value={sim[axis]} onChange={e=>{cancelAnimationFrame(raf.current);setSim({...sim,[axis]:+e.target.value})}}/></label>)}
        <button className="button secondary" onClick={()=>{cancelAnimationFrame(raf.current);setSim(initial)}}><RotateCcw size={15}/> Reset orientation</button>
        <label>Saved pointer recording<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choose a recording</option>
          {data.data?.samples.map(sample=><option key={sample.id} value={sample.id}>{data.data?.classes.find(c=>c.id===sample.class_id)?.name ?? sample.class_id} · {sample.id.slice(0,6)}</option>)}</select></label>
        <button className="button secondary" onClick={replay} disabled={!selected}><Play size={15}/> Replay in simulation</button>
      </div></Panel>}</div>
    </div>
  </>
}
