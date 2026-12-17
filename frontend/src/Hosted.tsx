import { ArrowRight, FlaskConical, Monitor } from 'lucide-react'
import { Pad } from './trajectory'
import { Heading, Panel, Pill } from './ui'

const workspace = 'http://127.0.0.1:8787'

export default function Hosted({pageName}: {pageName:string}) {
  const path = location.pathname.replace(/\/$/, '') || '/'
  const hasPad = path === '/' || path === '/lab' || path === '/terminal'
  const local = workspace + (path === '/' ? '/lab' : path)
  return <>
    <Heading name={path === '/' ? 'GHOSTKEY' : pageName}
      summary="Try pointer capture in this browser, or open the research workspace running on your Mac."
      actions={<a className="button primary" href={local}><Monitor size={16}/> Open Mac workspace <ArrowRight size={16}/></a>}/>
    {hasPad && <Panel title="Gesture drawing demo" icon={<FlaskConical size={17}/>} action={<Pill tone="cyan">BROWSER ONLY</Pill>}>
      <Pad onDraw={()=>undefined}/>
      <p className="panel-note">Draw with a trackpad or select Hover to draw for an air mouse. Strokes stay in this tab and disappear on reload.</p>
    </Panel>}
    <Panel title="Mac workspace" icon={<Monitor size={17}/>}>
      <div className="doc-body"><p>Launch GHOSTKEY on your Mac to save recordings, train on Metal, open private alerts, or connect the ESP32. The workspace link connects to the computer opening this page.</p></div>
    </Panel>
  </>
}
