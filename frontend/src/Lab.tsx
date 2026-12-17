import { useState } from 'react'
import { Activity, ArrowRight, Database, Download, FlaskConical, Plus, ScanLine, Trash2, Waves } from 'lucide-react'
import { api, num, useRemote, type Dataset, type Drawing, type Recording, type Role, type Session } from './api'
import { Chart, sequence, Table } from './charts'
import { Pad, Trajectory } from './trajectory'
import { Empty, Heading, Notice, Panel, Pill, stop } from './ui'

const challenges:Record<string,string> = {random:'Random movement',incomplete:'Incomplete gesture',similar:'Similar but incorrect',
  reversed:'Reversed gesture', fast:'Unusually fast',slow:'Unusually slow',volunteer:'Consenting volunteer'}

export default function Lab() {
  const remote = useRemote<Dataset>('/dataset')
  const [selectedClass,setClass]=useState('normal')
  const [session,setSession]=useState('primary')
  const [className,setClassName]=useState('')
  const [role,setRole]=useState<Role>('invalid')
  const [sessionName,setSessionName]=useState('')
  const [sessionKind,setSessionKind]=useState<Session['kind']>('development')
  const [challenge,setChallenge]=useState('')
  const [consent,setConsent]=useState(false)
  const [draw,setDraw]=useState<Drawing>()
  const [record,setRecord]=useState<Recording>()
  const [alternatives,setAlternatives]=useState<Recording['points'][]>([])
  const [rotation,setRotation]=useState(0)
  const [distortion,setDistortion]=useState(0)
  const [seed,setSeed]=useState(42)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const [confirmDelete,setConfirmDelete]=useState(false)
  const [filter,setFilter]=useState('')
  const {classes=[],sessions=[],samples=[]}=remote.data ?? {}
  const classFor=(id:string)=>classes.find(entry=>entry.id===id)?.name ?? id
  const allowChallenge=classes.find(entry=>entry.id===selectedClass)?.role==='invalid'

  function action(task:()=>Promise<void>){
    setError('');setMessage('')
    stop(task,setError)
  }
  function select(item:Recording){
    setRecord(item);setAlternatives([]);setConfirmDelete(false)
  }

  return <>
    <Heading name="Data Laboratory" summary="Capture, replay and inspect the original gestures that teach your models."
      actions={<a href="/foundry" className="button secondary">Neural Foundry <ArrowRight size={16}/></a>}/>
    {(remote.error || error) && <Notice error>{remote.error || error}</Notice>}{message && <Notice>{message}</Notice>}
    <div className="lab-grid">
      <Panel title="Gesture capture" icon={<ScanLine size={17}/>} action={<Pill tone="cyan">POINTER INPUT</Pill>}>
        <div className="capture-config">
          <label>Gesture class<select value={selectedClass} onChange={e=>{setClass(e.target.value);setChallenge('')}}>
            {classes.map(entry=><option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
          <label>Recording session<select value={session} onChange={e=>setSession(e.target.value)}>
            {sessions.map(entry=><option key={entry.id} value={entry.id}>{entry.name} · {entry.kind}</option>)}</select></label>
          {allowChallenge && <label>Challenge protocol<select value={challenge} onChange={e=>{setChallenge(e.target.value);setConsent(false)}}>
            <option value="">Ordinary recording</option>{Object.entries(challenges).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}
          {challenge==='volunteer' && <label className="checkbox"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> Volunteer consent confirmed</label>}
        </div>
        <Pad onDraw={setDraw} disabled={busy} wired/>
        <div className="panel-controls"><span className="muted">{draw?.points.length ? 'Stroke ready to save' : 'Capture starts only inside the canvas.'}</span>
          <button className="button primary" disabled={!draw?.points.length || !selectedClass || !session || busy || (challenge==='volunteer' && !consent)}
            onClick={()=>action(async ()=>{
              if(!draw) return
              setBusy(true)
              try {
                const result=await api<Recording>('/samples','POST',{...draw,class_id:selectedClass,session_id:session,
                  challenge:allowChallenge && challenge ? challenge : null,volunteer_consent:consent})
                select(result);setDraw(undefined);remote.refresh();setMessage('Recording saved locally.')
              } finally {setBusy(false)}
            })}><Plus size={17}/> {busy ? 'Saving…' : 'Save recording'}</button>
        </div>
      </Panel>
      <div className="stack">
        <Panel title="Gesture classes" icon={<FlaskConical size={17}/>}>
          <div className="class-list">{classes.map((entry,i)=><div key={entry.id}><span className={'class-dot '+entry.role}/><strong>{entry.name}</strong>
            <span className="mono muted">{samples.filter(s=>s.class_id===entry.id).length}</span><span className="sr-only">Class {i+1}</span></div>)}</div>
          <form className="mini-form" onSubmit={e=>{e.preventDefault();action(async ()=>{
            const entry=await api<{id:string}>('/classes','POST',{name:className,role})
            setClass(entry.id);setClassName('');setChallenge('');remote.refresh();setMessage('Gesture class added.')
          })}}>
            <label>New class name<input value={className} onChange={e=>setClassName(e.target.value)} required maxLength={64} placeholder="e.g. Signature loop"/></label>
            <label>Access role<select value={role} onChange={e=>setRole(e.target.value as Role)}><option value="invalid">Deny</option><option value="normal">Grant</option><option value="distress">Grant + private distress</option></select></label>
            <button className="button secondary"><Plus size={16}/> Add class</button>
          </form>
        </Panel>
        <Panel title="Session protocol" icon={<Database size={17}/>}>
          <p className="panel-note">Reserve validation and independent test sessions before collecting. Each reserved partition needs every trained class.</p>
          <form className="mini-form" onSubmit={e=>{e.preventDefault();action(async ()=>{
            const entry=await api<Session>('/sessions','POST',{name:sessionName,kind:sessionKind})
            setSession(entry.id);setSessionName('');remote.refresh();setMessage('Recording session created.')
          })}}>
            <label>New session name<input value={sessionName} onChange={e=>setSessionName(e.target.value)} required maxLength={64} placeholder="e.g. Afternoon holdout"/></label>
            <label>Partition<select value={sessionKind} onChange={e=>setSessionKind(e.target.value as Session['kind'])}><option value="development">Development</option><option value="validation">Reserved validation</option><option value="test">Independent test</option></select></label>
            <button className="button secondary"><Plus size={16}/> Add session</button>
          </form>
        </Panel>
      </div>
    </div>
    <div className="grid-two">
      <Panel title="Recordings" icon={<Database size={17}/>} action={<Pill>{samples.length} LOCAL</Pill>}>
        {samples.length===0 ? <Empty title="Your dataset starts here">Save a gesture to inspect its trajectory and compare augmentations.</Empty> :
          <><div className="filter-row"><label>Filter by class<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All gesture classes</option>
            {classes.map(entry=><option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label></div>
            <Table headers={['Class','Session','Duration','']}>{samples.filter(item=>!filter || item.class_id===filter).map(item=><tr key={item.id}>
              <td>{classFor(item.class_id)}{item.challenge && <small>{challenges[item.challenge]}</small>}</td>
              <td>{sessions.find(s=>s.id===item.session_id)?.name ?? item.session_id}</td><td className="mono">{Math.round(item.stats.duration)} ms</td>
              <td><button className="text-button" type="button" aria-pressed={record?.id===item.id}
                onClick={()=>action(async()=>select(await api<Recording>('/samples/'+item.id)))}>Inspect <ArrowRight size={14}/></button></td>
            </tr>)}</Table></>}
      </Panel>
      <Panel title="Trajectory inspector" icon={<Waves size={17}/>}>
        {!record ? <Empty title="Choose a recording">Replay a saved gesture and inspect its measured motion.</Empty> :
          <div className="inspector"><div className="section-row"><strong>{classFor(record.class_id)}</strong><span className="mono muted">{record.pointer.toUpperCase()}</span></div>
            <Trajectory points={record.points} alternatives={alternatives} replay/>
            <div className="quick-stats"><span>{num(record.stats.distance,0)} px travelled</span><span>{record.stats.pauses} pause segments</span><span>{record.stats.turns} sharp turns</span></div>
            <Chart title="Pointer speed and acceleration" xLabel="Resampled time index" yLabel="Acceleration (pixels/s²)" series={[{name:'Acceleration · px/s²',points:sequence(record.stats.acceleration)}]}/>
            <Chart title="Pointer velocity" xLabel="Resampled time index" yLabel="Speed (pixels/s)" series={[{name:'Speed · px/s',points:sequence(record.stats.speed)}]}/>
            <Chart title="Movement direction" xLabel="Resampled time index" yLabel="Direction (radians)" bounds={[[0,63],[Math.min(0,...record.stats.direction),Math.max(.1,...record.stats.direction)]]}
              series={[{name:'Direction · radians, unwrapped',points:sequence(record.stats.direction)}]}/>
            <details><summary><Activity size={15}/> Raw and preprocessed data</summary><p className="muted">{record.points.length} original samples · {record.features.length} × {record.features[0]?.length ?? 0} model features · {record.points.some(p=>p.p!==undefined) ? 'Pressure present' : 'Pressure unavailable'}</p>
              <a className="button secondary" download={'ghostkey-'+record.id.slice(0,8)+'.json'} href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(record))}><Download size={15}/> Export recording</a></details>
            <details open><summary><FlaskConical size={15}/> Augmentation preview</summary><p className="muted">Review variants for class meaning before enabling rotation or distortion in training.</p>
              <div className="form-grid"><label>Seed<input type="number" value={seed} min={0} onChange={e=>setSeed(+e.target.value)}/></label>
                <label>Rotation ±°<input type="number" value={rotation} min={0} max={8} onChange={e=>setRotation(+e.target.value)}/></label>
                <label>Distortion %<input type="number" value={distortion} min={0} max={3.5} step={.1} onChange={e=>setDistortion(+e.target.value)}/></label></div>
              <button className="button secondary" onClick={()=>action(async()=>{
                const response=await api<{points:Recording['points'][]}>('/samples/'+record.id+'/augment','POST',{seed,rotation,distortion:distortion/100})
                setAlternatives(response.points)
              })}>Preview on trajectory</button>
              {alternatives.length>0 && <div className="preview-legend">Solid = original. Dashed = generated variants.</div>}
            </details>
            <div className="action-row">{confirmDelete ? <><button className="button danger" onClick={()=>action(async()=>{
              await api('/samples/'+record.id,'DELETE');setRecord(undefined);remote.refresh();setConfirmDelete(false);setMessage('Recording deleted.')
            })}>Confirm deletion</button><button className="button secondary" onClick={()=>setConfirmDelete(false)}>Cancel</button></> :
              <button className="text-button danger" onClick={()=>setConfirmDelete(true)}><Trash2 size={15}/> Delete recording</button>}</div>
          </div>}
      </Panel>
    </div>
  </>
}
