import { useEffect, useRef } from 'react'
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Cpu, Database, Fingerprint, FlaskConical, HardDrive, Layers3, LockKeyhole, Workflow } from 'lucide-react'
import { bytes, modelName, useRemote, type Dataset, type RunSummary, type Status } from './api'
import { Metric, Panel, Pill } from './ui'

function SignalIllustration() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const paint = () => {
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const {width:w,height:h} = canvas.getBoundingClientRect()
      const ratio = Math.min(2, devicePixelRatio)
      canvas.width = w * ratio; canvas.height = h * ratio
      ctx.scale(ratio,ratio)
      const ox = w*.57, oy = h*.51, radius = Math.min(h*.408,w*.30)
      const grid = 23
      ctx.lineWidth = 1
      for (let x = ox % grid; x < w; x += grid) for (let y = oy % grid; y < h; y += grid) {
        const d = Math.hypot((x-ox)*.7,y-oy)
        ctx.fillStyle = 'rgba(124,196,215,' + Math.max(0,.38-d/(w*1.4)) + ')'
        ctx.fillRect(x,y,1,1)
      }
      ctx.strokeStyle = '#26434c'
      ctx.setLineDash([3,6])
      ctx.beginPath();ctx.moveTo(ox-radius*1.32,oy);ctx.lineTo(ox+radius*1.38,oy)
      ctx.moveTo(ox,oy-radius*1.11);ctx.lineTo(ox,oy+radius*1.11);ctx.stroke()
      ;[.32,.57,.82,1].forEach((factor,index) => {
        ctx.setLineDash(index===3 ? [2,5] : [])
        ctx.strokeStyle = index===3 ? '#2b4b54' : '#1d343e'
        ctx.beginPath();ctx.ellipse(ox,oy,radius*1.27*factor,radius*factor,0,0,Math.PI*2);ctx.stroke()
      })
      ctx.setLineDash([])
      const f = (t:number, scale=1) => {
        const angle = (t*.92+.06)*Math.PI*2
        return [ox + radius*scale*(1.02*Math.sin(angle*1.94)+.26*Math.cos(angle*3+.4)),
          oy + radius*scale*(.64*Math.cos(angle*1.12)+.18*Math.sin(angle*3+.4))]
      }
      for (let strand=-2;strand<=2;strand++) {
        ctx.beginPath()
        for (let i=0;i<=190;i++) {
          const [x,y]=f(i/190,1+strand*.048)
          if (i === 0) ctx.moveTo(x,y); else ctx.lineTo(x,y)
        }
        ctx.strokeStyle = strand===0 ? '#70eff6' : 'rgba(72,188,205,.24)'
        ctx.lineWidth = strand===0 ? 2.2 : .8
        ctx.shadowBlur = strand===0 ? 11 : 0; ctx.shadowColor = '#50cbdc'
        ctx.stroke()
      }
      ctx.shadowBlur=0
      for (const [i,t] of [.06,.19,.37,.62,.80,1].entries()) {
        const [x,y]=f(t)
        ctx.beginPath();ctx.arc(x,y,i===5 ? 4 : 2.5,0,Math.PI*2)
        ctx.fillStyle=i===5 ? '#d1fbff' : '#80edfa';ctx.fill()
        if(i===5 || i===0) {
          ctx.strokeStyle='#4c9eae';ctx.lineWidth=1
          ctx.beginPath();ctx.arc(x,y,8,0,Math.PI*2);ctx.stroke()
        }
      }
    }
    const observer = new ResizeObserver(paint); observer.observe(canvas); paint()
    return () => observer.disconnect()
  }, [])
  return <div className="hero-figure"><canvas ref={ref} aria-hidden="true"/><span className="figure-label"><span/> SIMULATED TRAJECTORY</span></div>
}

export default function Command({status}: {status?:Status}) {
  const {data:dataset} = useRemote<Dataset>('/dataset')
  const {data:runs} = useRemote<RunSummary[]>('/runs')
  const complete = runs?.filter(run => run.status === 'complete').length
  const active = status?.active?.split('/')[1]
  const count = dataset?.samples.length
  return <>
    <div className="dashboard-title"><div><div className="eyebrow"><span/> EXPERIMENT WORKSPACE</div><h1>Command Centre</h1></div><a href="/twin" className="button secondary desktop-only"><Activity size={16}/> Digital twin <ArrowUpRight size={14}/></a></div>
    <section className="hero">
      <SignalIllustration/>
      <div className="hero-copy"><div className="hero-tag"><Activity size={15}/> GESTURE INTELLIGENCE</div>
        <h2>Gesture input.<br/><em>Neural recognition.</em></h2>
        <p>Record custom gestures, compare neural models and test real-time recognition on your own hardware.</p>
        <div className="hero-actions"><a className="button primary" href="/lab"><FlaskConical size={17}/> Record a gesture <ArrowRight size={16}/></a><a className="button secondary" href="/terminal"><Fingerprint size={16}/> Open terminal</a></div>
      </div>
    </section>
    <div className="summary-grid">
      <Metric icon={<Database size={16}/>} label="Recorded samples" value={count == null ? '—' : String(count).padStart(2,'0')} detail={dataset ? dataset.classes.length + ' gesture classes' : 'Local dataset'}/>
      <Metric icon={<Layers3 size={17}/>} label="Completed experiments" value={complete == null ? '—' : String(complete).padStart(2,'0')} detail="Six model families"/>
      <Metric icon={<Cpu size={17}/>} label="Compute backend" value={status?.device.backend.toUpperCase() ?? '—'} detail={status?.device.name ?? 'Detecting hardware'}/>
      <Metric icon={<LockKeyhole size={16}/>} label="Active recognizer" value={active ? active.toUpperCase() : 'Standby'} detail={active ? modelName(active) : 'Activate a trained model'}/>
    </div>
    <div className="command-grid">
      <Panel title="Experiment workflow" icon={<Workflow size={17}/>} action={<ArrowDownRight size={16} className="muted"/>}>
        {[
          ['/lab','Collect recordings','Capture and inspect original trajectories',FlaskConical],
          ['/foundry','Train models','Configure training and monitor compute',Cpu],
          ['/observatory','Evaluate results','Review held-out metrics and activate a model',Layers3],
        ].map(([href,label,description,Icon],index) => {
          const RowIcon=Icon as typeof Cpu
          return <a className="workflow-row" key={String(href)} href={String(href)}><span className="workflow-icon"><RowIcon size={17}/></span>
            <span><strong>{String(label)}</strong><small>{String(description)}</small></span><ArrowRight size={15} className="workflow-arrow"/><span className="sr-only"> Step {index+1}</span></a>
        })}
      </Panel>
      <Panel title="Compute profile" icon={<HardDrive size={17}/>} action={<Pill tone={status ? 'green' : ''}>{status ? 'DETECTED' : 'PENDING'}</Pill>}>
        <dl className="profile"><div><dt>Training device</dt><dd>{status?.device.name ?? '—'}</dd></div><div><dt>Process memory</dt><dd>{bytes(status?.telemetry.rss_bytes)}</dd></div><div><dt>Recognition device</dt><dd>CPU</dd></div><div><dt>Motion input</dt><dd>{status?.imu.connected ? 'MPU6050 telemetry' : 'Mouse / trackpad'}</dd></div></dl>
      </Panel>
    </div>
  </>
}
