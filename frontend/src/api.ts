import { useEffect, useRef, useState } from 'react'

export interface Point { x: number; y: number; t: number; p?: number }
export type Drawing = { points: Point[]; pointer: string }
export type Role = 'normal' | 'distress' | 'invalid'
export type GestureClass = { id: string; name: string; role: Role }
export type Session = { id: string; name: string; kind: 'development' | 'validation' | 'test'; created: string }
export type Stats = { duration: number; distance: number; pauses: number; turns: number; speed: number[]; acceleration: number[]; direction: number[]; curvature: number[] }
export type Sample = { id: string; class_id: string; session_id: string; created: string; stats: Stats; pointer: string; challenge: string | null }
export type Recording = Sample & { points: Point[]; features: number[][] }
export type Dataset = { classes: GestureClass[]; sessions: Session[]; samples: Sample[] }
export type Telemetry = { gpu_bytes: number | null; driver_bytes: number | null; gpu_util: number | null; rss_bytes: number }
export type Device = { backend: string; name: string; available: string[]; torch: string }
export type Job = Partial<Telemetry> & { id?: string; type?: string; phase?: string; status?: string; model?: string; error?: string; backend?: string;
  epoch?: number; epochs?: number; accuracy?: number; validation_accuracy?: number; loss?: number; validation_loss?: number; lr?: number;
  samples_per_second?: number; parameters?: number; elapsed?: number; amp?: boolean; completed?: number; restart?: number; restarts?: number }
export type IMU = { mode: 'simulation' | 'sensor'; connected: boolean; state: string; windows: number;
  pointer?: 'awaiting_permission' | 'waiting_for_wired_reports' | 'wired' | 'canvas_usb';
  frame: null | { t: number; pitch: number; roll: number; accel: number[]; gyro: number[] } }
export type Status = { device: Device; telemetry: Telemetry; active: string | null; job: Job; imu: IMU; architectures: Record<string, string[]> }
export type RunSummary = { id: string; status: string; created: string; selected: string[]; backend: string; recommended: string | null; error?: string;
  models: {model: string; backend: string; parameters: number; bytes: number; latency_ms: number}[] }
export type Performance = { n: number; accuracy: number; macro_f1: number; far: number; frr: number; auc: number; ece: number; genuine: number; negative: number; misroutes: number;
  confusion: number[][]; roc: number[][]; calibration: {count: number; confidence: number; accuracy: number}[];
  classes: {precision: number; recall: number; f1: number; n: number}[] }
export type Model = { model: string; backend: string; parameters: number; bytes: number; latency_ms: number; p95_ms: number;
  metrics: Performance; legacy_metrics?: {far: number; frr: number; misroutes: number};
  validation: {far: number; frr: number; accuracy: number; macro_f1: number; stress_far?: number}; history: Job[];
  calibration: {temperature: number; threshold: number; distance_max: number; validation_size: number;
    stress_validation_size?: number; gates?: ({threshold: number; margin: number; distance_max: number} | null)[]};
  landscape: null | {axis: number[]; loss: number[][]; method: string};
  tuning: null | {best_lr: number; validation_loss: number; trials: number};
  embedding: {train: number[][]; test: number[][]; test_ids: string[]; variance: number[]; method: string; bounds: number[][]; side: number; regions: number[][]};
  robustness: Record<string, {generated: number; recorded: number; denied: number; accepted: number; generated_accepted?: number; recorded_accepted?: number}> }
export type Run = RunSummary & { result: {labels: string[]; names: string[]; models: Model[]; recommended: string; split: {
  train: string[]; validation: string[]; test: string[]; challenge: string[]; augmented_train: number;
  training_negatives?: number; discarded_augmentations?: number;
  test_by_session: boolean; validation_by_session: boolean
} } }
export type AuthEvent = Drawing & { id: string; created: string; model: string | null; prediction: string | null; role: Role | null;
  granted: boolean; distress: boolean; scores: Record<string, number>; reason: string; distance?: number; confidence?: number; latency_ms?: number }

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const hasBody = body !== undefined || method === 'POST'
  const result = await fetch('/api' + path, { method, headers: hasBody ? {'Content-Type':'application/json'} : {},
    ...(hasBody ? {body: JSON.stringify(body ?? {})} : {}) })
  if (!result.ok) {
    let message = 'Request failed (' + result.status + ').'
    try {
      const error = await result.json()
      if (typeof error.detail === 'string') message = error.detail
      if (Array.isArray(error.detail)) message = error.detail.map((item: { msg:string }) => item.msg).join(' ')
    } catch { /* Preserve HTTP fallback. */ }
    throw new Error(message)
  }
  return (result.status === 204 ? undefined : await result.json()) as T
}

export function useRemote<T>(path: string, interval = 0) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let disposed = false
    const load = () => {
      if (!path) return
      api<T>(path).then(value => {
        if (!disposed) {setData(value); setError('')}
      }, (issue: Error) => {
        if (!disposed) setError(issue.message)
      })
    }
    load()
    const timer = interval ? window.setInterval(load, interval) : undefined
    return () => {disposed = true; window.clearInterval(timer)}
  }, [path, interval, version])
  return {data, error, refresh: () => setVersion(current => current + 1)}
}

export function useSocket<T>(channel: string, receive: (value:T) => void, enabled = true) {
  const [connected, setConnected] = useState(false)
  const latest = useRef(receive)
  latest.current = receive
  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let timer = 0
    let socket: WebSocket
    const open = () => {
      const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(scheme + '//' + location.host + '/ws/' + channel)
      socket.onopen = () => {if (!disposed) setConnected(true)}
      socket.onmessage = (event: MessageEvent<string>) => {if (!disposed) latest.current(JSON.parse(event.data) as T)}
      socket.onclose = () => {
        if (!disposed) {setConnected(false); timer = window.setTimeout(open, 1800)}
      }
    }
    open()
    return () => { disposed = true; setConnected(false); window.clearTimeout(timer); socket?.close() }
  }, [channel, enabled])
  return connected
}

export const pct = (value?: number | null) => value == null ? '—' : (value * 100).toFixed(1) + '%'
export const num = (value?: number | null, digits = 2) => value == null ? '—' : value.toFixed(digits)
export const bytes = (value?: number | null) => value == null ? '—' : value >= 1048576 ? (value / 1048576).toFixed(1) + ' MB' : (value / 1024).toFixed(1) + ' KB'
export const modelName = (model?: string) => ({dtw:'DTW · KNN', mlp:'Multilayer Perceptron', cnn:'1D Convolutional', gru:'Bidirectional GRU',
  transformer:'Temporal Transformer', siamese:'Siamese CNN'} as Record<string,string>)[model ?? ''] ?? 'No model selected'
