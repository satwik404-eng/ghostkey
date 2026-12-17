import { useState } from 'react'
import { Activity, ArrowRight, Cpu, Gauge, HardDrive, Play } from 'lucide-react'
import { api, bytes, modelName, num, pct, useRemote, useSocket, type Dataset, type Job, type RunSummary, type Status } from './api'
import { Chart, Table } from './charts'
import { Empty, Heading, Metric, Notice, Panel, Pill, stop } from './ui'

const defaults={model:'all',epochs:25,batch:24,lr:.001,seed:42,augmentations:1,rotation:0,distortion:0,trials:0,restarts:1,device:'auto'}

export default function Foundry({status,refresh}: {status?:Status;refresh:()=>void}) {
  const runs=useRemote<RunSummary[]>('/runs')
  const dataset=useRemote<Dataset>('/dataset')
  const [config,setConfig]=useState(defaults)
  const [live,setLive]=useState<Job>()
  const [history,setHistory]=useState<Job[]>([])
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const job=live ?? status?.job
  const connected=useSocket<Job>('training', payload=>{
    if(payload.type !== 'job') return
    setLive(payload)
    if(payload.phase==='epoch')setHistory(values=>[...values.filter(item=>item.id!==payload.id || item.epoch!==payload.epoch || item.model!==payload.model || item.restart!==payload.restart),payload])
    if(payload.status==='complete' || payload.status==='failed'){runs.refresh();refresh()}
  })
  const current=history.filter(item=>item.model===job?.model && item.id===job?.id && item.restart===job?.restart)
  const series = (key:'loss'|'validation_loss'|'accuracy'|'validation_accuracy') => current.flatMap(item=>{
    const y=item[key];return item.epoch===undefined || y===undefined ? [] : [[item.epoch,y]]
  })
  const running=job?.status==='running'
  const metrics=job?.epoch ? job : status?.telemetry ?? {}
  const field=(key:keyof typeof config,text:string,min:number,max:number,step=1)=>
    <label>{text}<input type="number" value={config[key]} required step={step} min={min} max={max} onChange={e=>setConfig({...config,[key]:+e.target.value})}/></label>
  return <>
    <Heading name="Neural Foundry" summary="Train reproducible PyTorch experiments and compare them against the DTW baseline."
      actions={<a href="/observatory" className="button secondary">Model Observatory <ArrowRight size={16}/></a>}/>
    {(error || runs.error || job?.error) && <Notice error>{error || runs.error || job?.error}</Notice>}
    <div className="grid-two foundry-grid">
      <Panel title="Experiment configuration" icon={<Cpu size={17}/>} action={<Pill tone={connected ? 'green' : 'amber'}>{connected ? 'LIVE LINK' : 'RECONNECTING'}</Pill>}>
        <form className="form-panel" onSubmit={e=>{e.preventDefault();setPending(true);setError('');stop(async()=>{
          try {setHistory([]);setLive({...(await api<Job>('/runs','POST',{...config,distortion:config.distortion/100})),type:'job',phase:'queued'});runs.refresh()}
          finally {setPending(false)}
        },setError)}}>
          <div className="form-grid"><label>Architecture<select value={config.model} onChange={e=>setConfig({...config,model:e.target.value})}>
            <option value="all">Compare all six</option>{Object.keys(status?.architectures ?? {dtw:[],mlp:[],cnn:[],gru:[],transformer:[],siamese:[]}).map(key=><option value={key} key={key}>{modelName(key)}</option>)}</select></label>
            <label>Training device<select value={config.device} onChange={e=>setConfig({...config,device:e.target.value})}>
              <option value="auto">Auto · {status?.device.backend.toUpperCase() ?? 'detect'}</option>
              {(status?.device.available ?? ['cpu']).map(device=><option key={device} value={device}>{device.toUpperCase()}</option>)}</select></label></div>
          <div className="form-grid">{field('epochs','Epochs',1,240)}{field('batch','Batch size',2,512)}{field('lr','Learning rate',.000001,.05,.000001)}{field('seed','Random seed',0,2147483647)}</div>
          <details><summary>Augmentation and tuning</summary>
            <div className="form-grid">{field('augmentations','Variants per original',0,8)}{field('trials','Optuna trials per neural model',0,25)}
              {field('rotation','Rotation ±°',0,8,.1)}{field('distortion','Distortion %',0,3.5,.1)}
              {field('restarts','Training starts per neural model',1,12)}</div>
            <p className="muted">Preview shape-changing settings in the Data Laboratory. Variants are generated from training originals only.</p>
          </details>
          <div className="action-row"><button className="button primary" disabled={running || pending}><Play size={16}/>{running ? 'Training in progress' : pending ? 'Queuing…' : 'Start experiment'}</button>
            <span className="muted">{dataset.data?.samples.filter(row=>!row.challenge).length ?? '—'} originals available</span></div>
          <p className="panel-note">Start with at least four originals for each class. Collect across separate sessions to measure generalisation.</p>
        </form>
      </Panel>
      <Panel title="Live compute telemetry" icon={<Gauge size={17}/>} action={<Pill tone={running ? 'cyan' : ''}>{running ? job.phase?.toUpperCase() : job?.status?.toUpperCase() ?? 'IDLE'}</Pill>}>
        <div className="foundry-metrics">
          <Metric label="Epoch" value={job?.epoch === undefined ? '—' : job.epoch+' / '+job.epochs} detail={job?.model
            ? modelName(job.model)+(job.restart ? ' · start '+job.restart+' of '+job.restarts : '') : 'Awaiting experiment'}/>
          <Metric label="Throughput" value={num(job?.samples_per_second,0)} detail="samples / second"/>
          <Metric label="GPU utilisation" value={metrics.gpu_util == null ? '—' : metrics.gpu_util+'%'} detail="Device-wide · where supported"/>
          <Metric label="GPU allocations" value={bytes(metrics.gpu_bytes)} detail={'Driver memory '+bytes(metrics.driver_bytes)}/>
          <Metric label="Process memory" value={bytes(metrics.rss_bytes)} detail="Resident memory"/>
          <Metric label="Parameters" value={job?.parameters?.toLocaleString() ?? '—'} detail={job?.backend ? job.backend.toUpperCase()+' · '+(job.amp ? 'mixed precision' : 'FP32') : 'Trainable model weights'}/>
          <Metric label="Learning rate" value={job?.lr?.toExponential(2) ?? '—'}/>
          <Metric label="Elapsed" value={job?.elapsed == null ? '—' : num(job.elapsed,1)+' s'}/>
        </div>
      </Panel>
    </div>
    <div className="grid-two">
      <Panel title="Objective by epoch" icon={<Activity size={17}/>} action={job?.loss===undefined ? undefined : <span className="mono muted">{num(job.loss,4)} / {num(job.validation_loss,4)}</span>}>
        <Chart title="Training and validation loss" xLabel="Epoch" yLabel="Loss" series={[{name:job?.model==='siamese' ? 'Pair contrastive loss' : 'Training loss',points:series('loss')},{name:'Validation loss',points:series('validation_loss')}]}/>
      </Panel>
      <Panel title="Accuracy by epoch" icon={<Activity size={17}/>} action={job?.accuracy===undefined ? undefined : <span className="mono muted">{pct(job.accuracy)} / {pct(job.validation_accuracy)}</span>}>
        <Chart title="Training and validation accuracy" xLabel="Epoch" yLabel="Accuracy fraction" bounds={[[0,Math.max(job?.epoch ?? 1,1)],[0,1]]}
          series={[{name:'Training',points:series('accuracy')},{name:'Validation',points:series('validation_accuracy')}]}/>
      </Panel>
    </div>
    <Panel title="Experiment history" icon={<HardDrive size={17}/>}>
      {!runs.data?.length ? <Empty title="No experiments yet">Saved experiments and checkpoint links appear here after training.</Empty> :
        <Table headers={['Started','Architectures','Backend','Status','']}>{runs.data.map(run=><tr key={run.id}>
          <td>{new Date(run.created).toLocaleString()}</td><td>{run.selected.length===1 ? modelName(run.selected[0]) : run.selected.length+' models'}</td>
          <td className="mono">{run.backend.toUpperCase()}</td><td>{run.status}</td><td>{run.status==='complete' && <a className="text-button" href={'/observatory?run='+run.id}>Open results <ArrowRight size={14}/></a>}</td>
        </tr>)}</Table>}
    </Panel>
  </>
}
