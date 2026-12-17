import { useEffect, useRef, useState } from 'react'
import { Fingerprint, LockKeyhole, ShieldCheck, ShieldX } from 'lucide-react'
import { api, type Drawing, type Status } from './api'
import { Pad } from './trajectory'
import { Heading, Notice, Panel, Pill } from './ui'
import { LockMechanism } from './AccessExperience'

export default function Terminal({status}: {status?:Status}) {
  const [state,setState]=useState<'ready'|'busy'|'granted'|'denied'>('ready')
  const [error,setError]=useState('')
  const link=useRef<WebSocket | null>(null)
  const timeout=useRef(0)
  useEffect(()=>{
    let disposed=false
    const scheme=location.protocol==='https:' ? 'wss:' : 'ws:'
    const socket=new WebSocket(scheme+'//'+location.host+'/ws/terminal')
    link.current=socket
    const interrupt=()=>{
      if (!timeout.current || disposed) return
      clearTimeout(timeout.current);timeout.current=0
      setState('denied');setError('The live connection ended before verification completed.')
    }
    socket.onmessage=event=>{
      if (!timeout.current || disposed) return
      clearTimeout(timeout.current);timeout.current=0
      const result=JSON.parse(event.data) as {granted:boolean;error?:string}
      setState(result.granted ? 'granted' : 'denied')
      if(result.error)setError(result.error)
    }
    socket.onclose=interrupt
    return ()=>{disposed=true;clearTimeout(timeout.current);socket.close()}
  },[])
  const submit=async(drawing:Drawing)=>{
    if(!drawing.points.length){setState('ready');return}
    setState('busy');setError('')
    try {
      if(link.current?.readyState===WebSocket.OPEN){
        link.current.send(JSON.stringify(drawing))
        timeout.current=window.setTimeout(()=>{
          timeout.current=0;link.current?.close();setState('denied');setError('Verification timed out.')
        },8000)
        return
      }
      const response=await api<{granted:boolean}>('/auth','POST',drawing)
      setState(response.granted?'granted':'denied')
    }
    catch(issue){setError((issue as Error).message);setState('denied')}
  }
  return <>
    <Heading name="Authentication Terminal" summary="Draw your enrolled gesture to request access. The virtual lock stays closed if the gesture is uncertain."/>
    {error && <Notice error>{error}</Notice>}
    <div className="auth-shell">
      <Panel title="Access scanner" icon={<Fingerprint size={18}/>} action={<Pill tone={status?.active ? 'green' : 'amber'}>{status?.active ? 'READY' : 'MODEL INACTIVE'}</Pill>}>
        <div className="terminal-state-group">
          <LockMechanism unlocked={state==='granted'} compact/>
          <div className={'auth-state '+state} aria-live="polite">
            {state==='granted' ? <ShieldCheck size={22}/> : state==='denied' ? <ShieldX size={22}/> : <LockKeyhole size={22}/>}
            <strong>{state==='granted' ? 'ACCESS GRANTED' : state==='denied' ? 'ACCESS DENIED' : state==='busy' ? 'VERIFYING GESTURE' : 'AWAITING GESTURE'}</strong>
            <span className="terminal-state-detail">{state==='granted' ? 'Virtual lock open' : 'Virtual lock closed'}</span>
          </div>
        </div>
        <Pad onDraw={drawing=>void submit(drawing)} disabled={state==='busy'} compact wired/>
      </Panel>
    </div>
  </>
}
