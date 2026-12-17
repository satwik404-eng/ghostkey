import { useEffect, useState } from 'react'
import { Activity, LockKeyhole, LogOut, Radio, ShieldAlert } from 'lucide-react'
import { api, num, pct, useRemote, useSocket, type AuthEvent, type Dataset } from './api'
import { Table } from './charts'
import { Trajectory } from './trajectory'
import { Empty, Heading, Notice, Panel, Pill, stop } from './ui'

export default function Admin() {
  const session=useRemote<{authenticated:boolean}>('/admin/session')
  const dataset=useRemote<Dataset>('/dataset')
  const [granted,setGranted]=useState<boolean>()
  const logged=granted ?? session.data?.authenticated ?? false
  const [key,setKey]=useState('')
  const [events,setEvents]=useState<AuthEvent[]>([])
  const [selected,setSelected]=useState('')
  const [error,setError]=useState('')
  const [filter,setFilter]=useState('all')
  const connected=useSocket<{type:string;event?:AuthEvent}>('admin', message=>{
    if (message.type==='authentication' && message.event) {
      const event=message.event
      setEvents(items=>[event,...items.filter(item=>item.id!==event.id)].slice(0,100))
      if(event.distress)setSelected(event.id)
    }
    if(message.type==='connected')load()
  },logged)
  function load(){
    stop(async()=>{
      const history=await api<AuthEvent[]>('/admin/events')
      setEvents(current=>Array.from(new Map([...current,...history].map(event=>[event.id,event])).values())
        .sort((a,b)=>b.created.localeCompare(a.created)).slice(0,100))
    },setError)
  }
  useEffect(()=>{if(logged)load()},[logged])
  const event=logged ? events.find(entry=>entry.id===selected) : undefined
  const list=logged ? events.filter(entry=>filter==='all' || (filter==='distress' && entry.distress) || (filter==='denied' && !entry.granted)) : []
  const className=(id:string)=>dataset.data?.classes.find(c=>c.id===id)?.name ?? id
  return <>
    <Heading name="Administrator Console" summary="Review private distress signals and the local authentication audit trail."
      actions={logged && <button className="button secondary" onClick={()=>stop(async()=>{
        await api('/admin/session','DELETE');setGranted(false);setEvents([]);setSelected('');setError('')
      },setError)}><LogOut size={16}/> Lock console</button>}/>
    {error && <Notice error>{error}</Notice>}
    {!logged ? <div className="auth-shell"><Panel title="Administrator unlock" icon={<LockKeyhole size={17}/>}>
      <form className="form-panel" onSubmit={e=>{e.preventDefault();setError('');stop(async()=>{
        await api('/admin/session','POST',{key});setKey('');setGranted(true)
      },setError)}}>
        <p className="panel-note">Use the administrator key stored in the workspace’s local data directory.</p>
        <label>Administrator key<input type="password" autoComplete="current-password" value={key} onChange={e=>setKey(e.target.value)} required/></label>
        <button className="button primary"><LockKeyhole size={16}/> Unlock console</button>
      </form>
    </Panel></div> : <>
      <Panel title="Private alert stream" icon={<Radio size={17}/>} action={<Pill tone={connected ? 'green' : 'amber'}>{connected ? 'LIVE LINK' : 'RECONNECTING'}</Pill>}>
        <div className="private-alert" role="status"><ShieldAlert size={24}/><div><strong>{events.some(entry=>entry.distress) ? events.filter(entry=>entry.distress).length+' distress events in history' : 'No distress events'}</strong>
          <p>Distress signals appear here immediately after the terminal grants access.</p></div></div>
      </Panel>
      <div className="grid-two">
        <Panel title="Authentication events" icon={<Activity size={17}/>}>
          {events.length===0 ? <Empty title="No authentication attempts">Draw a gesture at the terminal to generate an event.</Empty> : <>
            <div className="filter-row"><label>Event filter<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All events</option><option value="distress">Distress only</option><option value="denied">Denied only</option></select></label></div>
            {!list.length ? <Empty title="No matching events">Select another event filter to see more of the audit trail.</Empty> :
              <Table headers={['Time','Public result','Private signal','']}>{list.map(entry=><tr key={entry.id}>
                <td>{new Date(entry.created).toLocaleTimeString()}</td><td>{entry.granted ? 'Granted' : 'Denied'}</td>
                <td>{entry.distress ? <Pill tone="red">DISTRESS</Pill> : '—'}</td>
                <td><button className="text-button" onClick={()=>setSelected(entry.id)} aria-pressed={entry.id===selected}>Inspect</button></td>
              </tr>)}</Table>}
          </>}
        </Panel>
        <Panel title="Prediction telemetry" icon={<ShieldAlert size={17}/>}>
          {!event ? <Empty title="Choose an event">Review the original stroke, model scores and access outcome.</Empty> : <div className="inspector">
            <div className="section-row"><strong>{event.granted ? 'Access granted' : 'Access denied'}</strong>{event.distress && <Pill tone="red">SILENT DISTRESS</Pill>}</div>
            <Trajectory points={event.points} replay/>
            {event.prediction && <p className="muted">Predicted {className(event.prediction)} · {num(event.latency_ms)} ms · distance {num(event.distance,3)}</p>}
            {Object.keys(event.scores).length ? <div className="score-list">{Object.entries(event.scores).sort((a,b)=>b[1]-a[1]).map(([id,score])=>
              <div key={id}><span>{className(id)}</span><meter min={0} max={1} value={score} aria-label={className(id)+' probability'}/><span className="mono">{pct(score)}</span></div>)}</div> :
              <Notice>{event.reason==='no_model' ? 'No model was active for this attempt.' : 'The drawing could not be scored.'}</Notice>}
          </div>}
        </Panel>
      </div>
    </>}
  </>
}
