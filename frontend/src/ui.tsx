import type { ReactNode } from 'react'
import { AlertCircle, ArrowUpRight, CircleHelp } from 'lucide-react'

export function Heading({ name, summary, actions }: {name: string; summary: string; actions?: ReactNode}) {
  return <div className="page-heading"><div><h1>{name}</h1><p>{summary}</p></div>{actions}</div>
}

export function Panel({title, icon, action, children, className = ''}: {title: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string}) {
  return <section className={'panel '+className}><header className="panel-title"><h2>{icon}{title}</h2>{action}</header>{children}</section>
}

export function Notice({children, error = false}: {children: ReactNode; error?: boolean}) {
  return <div className={'notice '+(error ? 'error' : '')} role={error ? 'alert' : 'status'}>{error ? <AlertCircle size={16}/> : <CircleHelp size={16}/>}<span>{children}</span></div>
}

export function Metric({label, value, detail, icon}: {label: string; value: ReactNode; detail?: ReactNode; icon?: ReactNode}) {
  return <div className="metric"><div className="metric-label">{icon}{label}</div><strong>{value}</strong>{detail && <small>{detail}</small>}</div>
}

export function Empty({title, children, href, action}: { title: string; children: ReactNode; href?: string; action?: string }) {
  return <div className="empty"><strong>{title}</strong><p>{children}</p>{href && <a className="button" href={href}>{action}<ArrowUpRight size={15}/></a>}</div>
}

export function Pill({children, tone = ''}: { children: ReactNode; tone?: string }) {
  return <span className={'pill '+tone}><i/>{children}</span>
}

export function stop(fn: () => Promise<void>, failure: (message:string) => void) {
  void fn().catch((issue: Error) => failure(issue.message))
}
