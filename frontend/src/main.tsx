import { lazy, Suspense, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, Boxes, ChevronRight, CircuitBoard, Cpu, Fingerprint, FlaskConical, Gauge, Menu, Radio, ShieldAlert, Telescope, X } from 'lucide-react'
import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-mono/400.css'
import './style.css'
import { useRemote, type Status } from './api'
import { Notice, Pill } from './ui'
import Command from './Command'
import AccessExperience from './AccessExperience'

const Lab = lazy(() => import('./Lab'))
const Foundry = lazy(() => import('./Foundry'))
const Observatory = lazy(() => import('./Observatory'))
const Terminal = lazy(() => import('./Terminal'))
const Admin = lazy(() => import('./Admin'))
const Twin = lazy(() => import('./Twin'))
const Hardware = lazy(() => import('./Hardware'))
const Hosted = lazy(() => import('./Hosted'))
const hosted = !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
const navigation = [
  {label:'Workspace', items:[['/workspace', 'Command Centre', Gauge, Command], ['/lab', 'Data Laboratory', FlaskConical, Lab],
    ['/foundry', 'Neural Foundry', Cpu, Foundry], ['/observatory', 'Model Observatory', Telescope, Observatory]]},
  {label:'Operations', items:[['/terminal', 'Authentication Terminal', Fingerprint, Terminal], ['/admin', 'Administrator Console', ShieldAlert, Admin]]},
  {label:'Device', items:[['/twin', 'Digital Twin', Boxes, Twin], ['/hardware', 'Hardware Integration', CircuitBoard, Hardware]]},
] as const

function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/'
  const item = navigation.flatMap(group => [...group.items]).find(entry => entry[0] === path) ?? navigation[0].items[0]
  const Page = hosted ? Hosted : item[3]
  const landing = path === '/'
  const remote = useRemote<Status>(hosted || landing ? '' : '/status', hosted || landing ? 0 : 7000)
  const [menu, setMenu] = useState(false)
  document.title = landing ? 'Ghostkey · Gesture authentication' : item[1] + ' · GHOSTKEY'
  if (landing) return <AccessExperience hosted={hosted}/>
  return <>
    <a href="#main" className="skip">Skip to content</a>
    <div className="shell">
      {menu && <button className="scrim" aria-label="Close navigation" onClick={() => setMenu(false)}/>}
      <aside className={'rail '+(menu ? 'open' : '')} id="navigation">
        <a className="brand" href="/" aria-label="GHOSTKEY home"><span className="brand-mark"><Activity size={23}/></span><span>GHOST<span>KEY</span><small>GESTURE INTELLIGENCE</small></span></a>
        <nav aria-label="Main navigation">{navigation.map(group => <div className="nav-group" key={group.label}>
          <div className="nav-label">{group.label}</div>
          {group.items.map(([href, name, Icon]) => <a key={href} className={'nav-link '+(href === path ? 'active' : '')}
            href={href} aria-current={href === path ? 'page' : undefined}><Icon size={16} strokeWidth={1.65}/><span>{name}</span>{href === path && <ChevronRight size={13} className="nav-arrow"/>}</a>)}
        </div>)}</nav>
        <div className="rail-foot"><span className="rail-foot-icon"><Radio size={16}/></span><div>{hosted ? 'Hosted interface' : 'Local workspace'}<small>{hosted ? 'Mac workspace via loopback' : 'Loopback connection'}</small></div></div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="location"><button className="icon-button mobile-menu" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-controls="navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={20}/> : <Menu size={20}/>}</button>
            <span className="location-root">GHOSTKEY</span><ChevronRight size={13}/><span>{item[1]}</span></div>
          <div className="top-status">{!hosted && <span className="top-device"><Cpu size={14}/>{path==='/terminal' ? 'CPU INFERENCE' : remote.data?.device.backend.toUpperCase() ?? 'Compute'}</span>}<Pill tone={hosted ? 'cyan' : remote.data ? 'green' : remote.error ? 'amber' : ''}>{hosted ? 'VERCEL' : remote.data ? 'LOCAL ONLINE' : remote.error ? 'OFFLINE' : 'CONNECTING'}</Pill></div>
        </header>
        <main id="main" className="content">
          {remote.error && <Notice error>{remote.error}</Notice>}
          <Suspense fallback={<div className="loading" role="status">Loading workspace…</div>}><Page status={remote.data} refresh={remote.refresh} pageName={item[1]}/></Suspense>
        </main>
        <footer className="workspace-footer"><span>GHOSTKEY <b>v0.1</b></span><span>RESEARCH PROTOTYPE</span></footer>
      </div>
    </div>
  </>
}

createRoot(document.getElementById('root')!).render(<App/>)
