import { useState } from 'react'
import { Activity, ArrowRight, Box, Download, Fingerprint, Layers3, Telescope } from 'lucide-react'
import { api, bytes, modelName, num, pct, useRemote, type Model, type Run, type RunSummary, type Status } from './api'
import { Chart, classColor, Table } from './charts'
import { Empty, Heading, Metric, Notice, Panel, Pill, stop } from './ui'

function Embedding({model,names}: {model:Model;names:string[]}) {
  const e=model.embedding, [[left,bottom],[right,top]]=e.bounds
  const x=(value:number)=>40+(value-left)*340/(right-left)
  const y=(value:number)=>199-(value-bottom)*178/(top-bottom)
  return <figure className="chart embedding"><svg viewBox="0 0 400 225" role="img" aria-label="Training and test feature embeddings in the first two PCA components">
    {e.regions.flatMap((row,i)=>row.map((mark,j)=><rect key={i*row.length+j} x={40+j*340/e.side} y={199-(i+1)*178/e.side}
      width={340/e.side+.2} height={178/e.side+.15} fill={mark<0 ? '#293339' : classColor(mark)} opacity={mark<0 ? .35 : .19}/>))}
    <path d="M40 21v178h340" fill="none" stroke="var(--muted)"/>
    {e.train.map(([px,py,group],i)=><circle key={'train-'+i} cx={x(px)} cy={y(py)} r="2.6" fill={classColor(group)} opacity=".68"/>)}
    {e.test.map(([px,py,group],i)=><rect key={e.test_ids[i]} x={x(px)-3} y={y(py)-3} width="6" height="6" rx="1" fill="var(--page)" stroke={classColor(group)} strokeWidth="1.6"/>)}
    <text x="210" y="219" textAnchor="middle">PC 1 · {pct(e.variance[0])} variance</text><text transform="translate(13 110) rotate(-90)" textAnchor="middle">PC 2 · {pct(e.variance[1])}</text>
  </svg><figcaption>{names.map((name,i)=><span key={name}><i style={{background:classColor(i)}}/>{name}</span>)}</figcaption>
  <p className="panel-note">{e.method}. Dots are train originals and outlined squares are test originals.</p></figure>
}

function Landscape({model}: {model:Model}) {
  const plane=model.landscape
  if(!plane) return <div className="chart-empty">{model.model==='dtw' ? 'DTW has no trainable neural parameter surface.' : 'The pairwise Siamese objective has no classification loss-plane projection.'}</div>
  const min=Math.min(...plane.loss.flat()), max=Math.max(...plane.loss.flat())
  return <figure className="chart landscape"><svg viewBox="0 0 400 225" role="img" aria-label="Two-dimensional loss projection around the selected checkpoint">
    {plane.loss.flatMap((row,i)=>row.map((value,j)=>{
      const z=(value-min)/Math.max(.00001,max-min)
      return <rect key={i*row.length+j} x={76+j*33} y={191-(i+1)*24} width="32" height="23"
        fill={'hsl('+(185+z*76)+' 57% '+(23+z*40)+'%)'}><title>{'Loss '+num(value,4)}</title></rect>
    }))}
    <rect x={76+3*33} y={191-4*24} width="32" height="23" fill="none" stroke="#e1f5f7" strokeWidth="2"/>
    <text x="190" y="216" textAnchor="middle">Parameter direction 2 · ±0.25</text><text transform="translate(52 109) rotate(-90)" textAnchor="middle">Direction 1 · ±0.25</text>
    <text x="322" y="57">{num(max,3)}</text><text x="322" y="190">{num(min,3)}</text>
    <defs><linearGradient id="loss-scale" x2="0%" y2="100%"><stop offset="0%" stopColor="hsl(261 57% 63%)"/><stop offset="100%" stopColor="hsl(185 57% 23%)"/></linearGradient></defs>
    <rect x="313" y="57" width="6" height="128" fill="url(#loss-scale)"/>
  </svg><p className="panel-note">{plane.method}. The outlined cell is the fitted checkpoint.</p></figure>
}

export default function Observatory({status,refresh}: {status?:Status;refresh:()=>void}) {
  const runs=useRemote<RunSummary[]>('/runs')
  const [choice,setChoice]=useState(new URLSearchParams(location.search).get('run') ?? '')
  const [selected,setSelected]=useState('')
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const complete=runs.data?.filter(run=>run.status==='complete') ?? []
  const id=complete.find(run=>run.id===choice)?.id ?? complete[0]?.id
  const details=useRemote<Run>(id ? '/runs/'+id : '')
  const run=details.data?.id===id ? details.data : undefined
  const result=run?.result
  const model=result?.models.find(entry=>entry.model===selected) ?? result?.models.find(entry=>entry.model===result.recommended)
  const names=result?.names ?? []
  const checkpoint=run && model ? run.id+'/'+model.model : ''
  const current=checkpoint && status?.active===checkpoint
  const activate=()=>{
    if(!run || !model) return
    setPending(true);setError('');setMessage('')
    stop(async()=>{
      try {await api('/runs/'+run.id+'/models/'+model.model+'/activate','POST');refresh();setMessage(modelName(model.model)+' is active on the Authentication Terminal.')}
      finally {setPending(false)}
    },setError)
  }
  return <>
    <Heading name="Model Observatory" summary="Compare checkpoints, inspect learned features and evaluate recognition on held-out recordings."
      actions={<a className="button secondary" href="/terminal"><Fingerprint size={16}/> Open terminal <ArrowRight size={15}/></a>}/>
    {(error || runs.error || details.error) && <Notice error>{error || runs.error || details.error}</Notice>}{message && <Notice>{message}</Notice>}
    {!id ? <Panel title="Experiment results" icon={<Telescope size={17}/>}>
      <Empty title="No evaluated checkpoints" href="/foundry" action="Open Neural Foundry">Complete a training run to see measured accuracy, rejection rates and model comparisons.</Empty>
    </Panel> : <Panel title="Checkpoint" icon={<Box size={17}/>} action={current ? <Pill tone="green">ACTIVE</Pill> : undefined}>
      <div className="checkpoint-row">
        <label>Experiment<select value={id} onChange={e=>{setChoice(e.target.value);setSelected('')}}>{complete.map(item=><option key={item.id} value={item.id}>{new Date(item.created).toLocaleString()} · {item.id.slice(0,8)}</option>)}</select></label>
        <label>Model<select value={model?.model ?? ''} onChange={e=>setSelected(e.target.value)}>
          {result?.models.map(item=><option key={item.model} value={item.model}>{modelName(item.model)}{result.recommended===item.model ? ' · Recommended' : ''}</option>)}</select></label>
        {run && model && <div className="action-row">
          <a href={'/api/runs/'+run.id+'/models/'+model.model+'/export'} className="button secondary"><Download size={16}/> Export checkpoint</a>
          <button className="button primary" disabled={!!current || pending} onClick={activate}>{current ? 'Active recognizer' : pending ? 'Activating…' : 'Activate model'}</button>
        </div>}
      </div>
    </Panel>}
    {model && result && <>
      <div className="summary-grid">
        <Metric label="Held-out accuracy" value={pct(model.metrics.accuracy)} detail={model.metrics.n+' original test strokes'}/>
        <Metric label="False acceptance" value={pct(model.metrics.far)} detail={model.metrics.negative+' denied-class originals'}/>
        <Metric label="False rejection" value={pct(model.metrics.frr)} detail={model.metrics.genuine+' genuine originals'}/>
        <Metric label="CPU inference · median" value={num(model.latency_ms)+' ms'} detail={'P95 '+num(model.p95_ms)+' ms · '+bytes(model.bytes)}/>
      </div>
      <div className="grid-two">
        <Panel title="Feature embeddings · PCA" icon={<Layers3 size={17}/>}><Embedding model={model} names={names}/></Panel>
        <Panel title="Loss landscape · 2D projection" icon={<Activity size={17}/>}><Landscape model={model}/></Panel>
      </div>
      {model.history.length>0 && <Panel title="Recorded fit history" icon={<Activity size={17}/>}>
        <Chart title="Archived training and validation objective" xLabel="Epoch" yLabel="Loss" series={[
          {name:model.model==='siamese' ? 'Training pair contrastive loss' : 'Training loss',points:model.history.flatMap(step=>step.epoch!=null && step.loss!=null ? [[step.epoch,step.loss]] : [])},
          {name:'Validation cross entropy',points:model.history.flatMap(step=>step.epoch!=null && step.validation_loss!=null ? [[step.epoch,step.validation_loss]] : [])},
        ]}/>
      </Panel>}
      <div className="grid-two">
        <Panel title="ROC · genuine vs denied"><Chart title="Receiver operating characteristic" xLabel="False positive rate" yLabel="True positive rate" bounds={[[0,1],[0,1]]}
          series={[{name:'Model · AUC '+num(model.metrics.auc,3),points:model.metrics.roc},{name:'Chance reference',tone:'#788b99',points:[[0,0],[1,1]]}]}/></Panel>
        <Panel title="Confidence reliability"><Chart title="Confidence calibration" xLabel="Mean predicted confidence" yLabel="Observed accuracy" bounds={[[0,1],[0,1]]}
          series={[{name:'Observed · ECE '+pct(model.metrics.ece),points:model.metrics.calibration.map(item=>[item.confidence,item.accuracy])},{name:'Ideal reliability',tone:'#788b99',points:[[0,0],[1,1]]}]}/>
          <p className="panel-note">Temperature {num(model.calibration.temperature,3)} · {model.metrics.misroutes} genuine misroutes</p></Panel>
      </div>
      {model.calibration.gates && <Panel title="Access decision thresholds">
        <Table headers={['Predicted class','Minimum confidence','Minimum score lead','Maximum distance']}>{model.calibration.gates.map((gate,i)=><tr key={names[i]}><th scope="row">{names[i]}</th>
          {gate ? <><td>{pct(gate.threshold)}</td><td>{pct(gate.margin)}</td><td>{num(gate.distance_max,3)}</td></> : <td colSpan={3}>Deny</td>}</tr>)}</Table>
        <p className="panel-note">The thresholds use original validation recordings and {model.calibration.stress_validation_size ?? 0} generated validation challenges. Test recordings stay held out.</p>
        {model.legacy_metrics && <p className="panel-note">On the same test recordings, false acceptance changed from {pct(model.legacy_metrics.far)} to {pct(model.metrics.far)} and false rejection changed from {pct(model.legacy_metrics.frr)} to {pct(model.metrics.frr)}.</p>}
      </Panel>}
      <div className="grid-two">
        <Panel title="Confusion matrix"><p className="panel-note">Rows are actual classes. Columns are top predictions before rejection.</p>
          <Table headers={['Actual / predicted',...names]}>{model.metrics.confusion.map((row,i)=><tr key={names[i]}><th scope="row">{names[i]}</th>
            {row.map((value,j)=><td key={names[j]} className={i===j ? 'matrix-correct' : ''}>{value}</td>)}</tr>)}</Table></Panel>
        <Panel title="Class metrics"><Table headers={['Class','Precision','Recall','F1','Support']}>{model.metrics.classes.map((row,i)=><tr key={names[i]}><th scope="row">{names[i]}</th>
          <td>{pct(row.precision)}</td><td>{pct(row.recall)}</td><td>{pct(row.f1)}</td><td>{row.n}</td></tr>)}</Table></Panel>
      </div>
      <Panel title="Comparison and selection">
        <Table headers={['Architecture','Val. FAR','Val. FRR','Val. challenge grants','Test macro F1','CPU median','Parameters','Checkpoint']}>{result.models.map(entry=><tr key={entry.model}>
          <th scope="row"><button className="text-button" onClick={()=>setSelected(entry.model)}>{modelName(entry.model)}</button>{entry.model===result.recommended && <small>Recommended</small>}</th>
          <td>{pct(entry.validation.far)}</td><td>{pct(entry.validation.frr)}</td><td>{pct(entry.validation.stress_far)}</td><td>{pct(entry.metrics.macro_f1)}</td><td>{num(entry.latency_ms)} ms</td><td>{entry.parameters.toLocaleString()}</td><td>{bytes(entry.bytes)}</td></tr>)}</Table>
        <p className="panel-note">{model.calibration.gates ? 'Ranking prioritises avoiding false grants and misroutes. It then weighs genuine rejections against grants on generated challenges, followed by validation macro F1, CPU latency and checkpoint size.' : 'This run used a shared confidence and distance threshold and ranked models on validation rejection cost.'}</p>
        {model.tuning && <p className="panel-note">Optuna selected LR {model.tuning.best_lr.toExponential(3)} across {model.tuning.trials} trials for this architecture.</p>}
      </Panel>
      <div className="grid-two">
        <Panel title="Unknown-gesture stress test"><Table headers={['Challenge','Generated grants','Recorded grants','Denied']}>{Object.entries(model.robustness).map(([key,value])=><tr key={key}><th scope="row">{key}</th><td>{value.generated_accepted ?? '—'} / {value.generated}</td><td>{value.recorded_accepted ?? '—'} / {value.recorded}</td><td>{value.denied}</td></tr>)}</Table>
          <p className="panel-note">Generated stress inputs come from held-out genuine recordings. Recorded challenge inputs are kept out of training and calibration. Speed variants probe invariance.</p></Panel>
        <Panel title="Architecture and partitions"><div className="architecture">{status?.architectures[model.model]?.map((block,i)=><div key={block}><span>{block}</span>{i+1<(status?.architectures[model.model]?.length ?? 0) && <ArrowRight size={14}/>}</div>)}</div>
          <dl className="profile"><div><dt>Originals · train / validation / test</dt><dd>{result.split.train.length} / {result.split.validation.length} / {result.split.test.length}</dd></div>
            <div><dt>Augmented train variants</dt><dd>{result.split.augmented_train}</dd></div>
            {result.split.training_negatives != null && <div><dt>Generated neural training negatives</dt><dd>{result.split.training_negatives}</dd></div>}
            {result.split.discarded_augmentations != null && <div><dt>Variants rejected by class guard</dt><dd>{result.split.discarded_augmentations}</dd></div>}
            <div><dt>Validation holdout</dt><dd>{result.split.validation_by_session ? 'Reserved session' : 'Stratified originals'}</dd></div>
            <div><dt>Test holdout</dt><dd>{result.split.test_by_session ? 'Independent session' : 'Stratified originals'}</dd></div></dl></Panel>
      </div>
    </>}
  </>
}
