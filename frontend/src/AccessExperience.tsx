import { useRef, useState } from 'react'
import { ArrowDown, ArrowRight, Fingerprint, LockKey, LockKeyOpen, ShieldCheck, Siren, XCircle } from '@phosphor-icons/react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import './access.css'

gsap.registerPlugin(useGSAP, ScrollTrigger)

const local = 'http://127.0.0.1:8787'
const scenarios = [
  { id: 'normal', label: 'Normal gesture', granted: true, distress: false },
  { id: 'distress', label: 'Distress gesture', granted: true, distress: true },
  { id: 'invalid', label: 'Unrecognised gesture', granted: false, distress: false },
] as const

export function LockMechanism({unlocked, compact = false}: {unlocked:boolean; compact?:boolean}) {
  const ref = useRef<HTMLDivElement>(null)
  const transition = useRef<gsap.core.Timeline | null>(null)
  useGSAP(()=>{
    const motion = gsap.matchMedia()
    motion.add('(prefers-reduced-motion: no-preference)',()=>{
      const q = gsap.utils.selector(ref)
      gsap.set(q('.vault-rotor'),{rotation:0})
      gsap.set(q('.vault-bolt'),{xPercent:0})
      transition.current = gsap.timeline({paused:true,defaults:{ease:'power2.inOut'}})
        .to(q('.vault-rotor'),{rotation:42,duration:.55},0)
        .to(q('.vault-bolt'),{xPercent:68,duration:.31},.18)
      return ()=>{transition.current=null}
    })
    return ()=>motion.revert()
  },{scope:ref})
  useGSAP(()=>{
    const animation = transition.current
    if (animation) unlocked ? animation.play() : animation.reverse()
  },{scope:ref,dependencies:[unlocked]})

  return <div ref={ref} className={'vault '+(compact?'vault-compact':'')} data-unlocked={unlocked} aria-hidden="true">
    <div className="vault-rail"><span className="vault-bolt"/><span/></div>
    <div className="vault-plate">
      <div className="vault-ticks"/>
      <div className="vault-rotor">
        <i/><i/><i/><i/>
      </div>
      <div className="vault-core">{unlocked ? <LockKeyOpen weight="light"/> : <LockKey weight="light"/>}</div>
    </div>
    <i className="vault-screw top"/><i className="vault-screw bottom"/>
  </div>
}

export default function AccessExperience({hosted}: {hosted:boolean}) {
  const root = useRef<HTMLDivElement>(null)
  const [scenario,setScenario] = useState<typeof scenarios[number]>(scenarios[2])
  const href = (page:string)=> hosted ? local+page : page

  useGSAP(()=>{
    const media=gsap.matchMedia()
    media.add('(prefers-reduced-motion: no-preference) and (pointer: fine)',()=>{
      const lenis = new Lenis({autoRaf:false, anchors:false, smoothWheel:true, lerp:.12})
      const tick = (seconds:number)=>lenis.raf(seconds*1000)
      lenis.on('scroll',ScrollTrigger.update)
      gsap.ticker.add(tick)
      return ()=>{
        gsap.ticker.remove(tick)
        lenis.destroy()
      }
    })
    media.add('(prefers-reduced-motion: no-preference)',()=>{
      const q = gsap.utils.selector(root)
      gsap.timeline({defaults:{ease:'power2.out'}})
        .from(q('.access-copy > *'),{y:8,stagger:.045,duration:.38})
        .from(q('.access-instrument'),{opacity:0,duration:.55},.1)
      for(const row of q('.access-principle')) {
        gsap.from(row,{y:8, duration:.38,ease:'power2.out',scrollTrigger:{trigger:row,start:'top 88%',once:true}})
      }
    })
    return ()=>media.revert()
  },{scope:root})

  return <div className="access-site" ref={root}>
    <a className="skip" href="#main">Skip to content</a>
    <header className="access-nav access-width">
      <a className="access-brand" href="/" aria-label="Ghostkey home"><Fingerprint size={24}/><span>Ghostkey</span></a>
      <nav aria-label="Main navigation">
        <a href="#why">Why Ghostkey</a>
        <a href={href('/lab')}>Data Laboratory</a>
        <a className="access-button access-button-outline" href={href('/terminal')}>Open terminal <ArrowRight size={16}/></a>
      </nav>
    </header>
    <main id="main" className="access-width">
      <section className="access-hero" aria-labelledby="access-title">
        <div className="access-copy">
          <span className="access-overline">Gesture authentication</span>
          <h1 id="access-title">Access under<br/>pressure</h1>
          <p>Your gesture opens the lock. A second gesture can open it too and quietly alert an administrator if someone is forcing you to unlock it.</p>
          <div className="access-actions">
            <a className="access-button access-button-primary" href={href('/terminal')}>Open terminal <ArrowRight size={18}/></a>
            <a className="access-button access-button-link" href="#why">How it works <ArrowDown size={16}/></a>
          </div>
          <small>Local research prototype</small>
        </div>
        <div className="access-instrument">
          <div className="access-instrument-head"><span>Access demonstration</span><span>Simulation</span></div>
          <div className="access-vault-stage"><LockMechanism unlocked={scenario.granted}/></div>
          <div className="access-result" aria-live="polite">
            <div><span>Public terminal</span><strong className={scenario.granted ? 'outcome-granted' : 'outcome-denied'}>
              {scenario.granted ? <LockKeyOpen size={16}/> : <LockKey size={16}/>}
              {scenario.granted ? 'Access granted' : 'Access denied'}</strong></div>
            <div><span>Private console</span><strong className={scenario.distress ? 'outcome-alert' : ''}>
              {scenario.distress ? <Siren size={16}/> : <ShieldCheck size={16}/>}
              {scenario.distress ? 'Distress alert' : 'No distress alert'}</strong></div>
          </div>
          <div role="group" aria-label="Simulate an access attempt" className="access-scenarios">
            {scenarios.map(item=><button type="button" key={item.id} aria-pressed={scenario.id===item.id}
              onClick={()=>setScenario(item)}>{item.label}</button>)}
          </div>
        </div>
      </section>
      <section className="access-why" id="why" aria-labelledby="why-title">
        <div className="access-why-head"><h2 id="why-title">When opening a lock is only half the job</h2>
          <p>Under pressure, a visible alarm can give the signal away. Ghostkey explores a way to grant access and tell an administrator privately, using the same public confirmation as a normal unlock.</p></div>
        <div className="access-principles">
          <article className="access-principle"><Fingerprint/><h3>Enrol your gestures</h3><p>Record a normal gesture and a distinct distress gesture. The trained model checks new strokes against your examples.</p></article>
          <article className="access-principle"><Siren/><h3>Keep the signal private</h3><p>Both approved gestures open the virtual lock. Only the administrator sees the distress alert.</p></article>
          <article className="access-principle"><XCircle/><h3>Stay locked on uncertainty</h3><p>Unrecognised gestures and scores below the decision thresholds are denied. Partial gestures are still a known weakness of the current model.</p></article>
        </div>
      </section>
    </main>
    <footer className="access-footer access-width">
      <span>Ghostkey</span>
      <nav aria-label="Research workspace">
        <a href={href('/workspace')}>Command Centre</a>
        <a href={href('/foundry')}>Neural Foundry</a>
        <a href={href('/observatory')}>Model Observatory</a>
        <a href={href('/twin')}>Digital Twin</a>
      </nav>
      <a href={href('/admin')}>Administrator Console</a>
    </footer>
  </div>
}
