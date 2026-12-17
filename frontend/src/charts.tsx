import type { ReactNode } from 'react'
import { num } from './api'

type Series = { points:number[][]; name:string; tone?:string }
const colors=['#6ee6f2','#a3ebbc','#efbc79','#9cafd0','#ed9ba2','#d5dbe3']

export function Chart({title, series, xLabel, yLabel, bounds}: {title:string; series:Series[]; xLabel:string; yLabel:string; bounds?:number[][]}) {
  const points=series.flatMap(line=>line.points)
  if(!points.length) return <div className="chart-empty">No measurements yet.</div>
  const maxX=bounds?.[0][1] ?? Math.max(1,...points.map(p=>p[0]))
  const minX=bounds?.[0][0] ?? Math.min(0,...points.map(p=>p[0]))
  const maxY=bounds?.[1][1] ?? Math.max(.001,...points.map(p=>p[1]))
  const minY=bounds?.[1][0] ?? Math.min(0,...points.map(p=>p[1]))
  const map=(p:number[])=>[52+(p[0]-minX)*304/Math.max(1e-6,maxX-minX),15+138-(p[1]-minY)*138/Math.max(1e-6,maxY-minY)]
  return <figure className="chart"><svg viewBox="0 0 370 188" role="img" aria-label={title+' ('+yLabel+' by '+xLabel+')'}>
    {[0,.25,.5,.75,1].map(k=>{
      const y=15+k*138
      return <g key={k}><line x1="52" x2="356" y1={y} y2={y} stroke="var(--line)"/>
        <text x="47" y={y+3} textAnchor="end">{num(maxY-(maxY-minY)*k,maxY>99 ? 0 : 2)}</text></g>
    })}
    {series.map((line,i)=><g key={line.name}><polyline fill="none" stroke={line.tone ?? colors[i%colors.length]}
      points={line.points.map(p=>map(p).join(',')).join(' ')} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/>
      {line.points.length===1 && <circle cx={map(line.points[0])[0]} cy={map(line.points[0])[1]} r={3} fill={line.tone ?? colors[i%colors.length]}/>}</g>)}
    <text x="52" y="170">{num(minX, maxX>10 ? 0 : 1)}</text><text x="356" y="170" textAnchor="end">{num(maxX,maxX>10 ? 0 : 1)}</text>
    <text x="204" y="183" textAnchor="middle">{xLabel}</text>
  </svg><figcaption>{series.map((line,i)=><span key={line.name}><i style={{background:line.tone ?? colors[i%colors.length]}}/>{line.name}</span>)}</figcaption></figure>
}

export const sequence = (values:number[]) => values.map((value,index)=>[index,value])
export const classColor = (index:number) => colors[index%colors.length]

export function Table({headers, children}: {headers:string[];children:ReactNode}) {
  return <div className="table-scroll"><table><thead><tr>{headers.map(header=><th key={header} scope="col">{header}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}
