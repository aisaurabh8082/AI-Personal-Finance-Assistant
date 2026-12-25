import type { BudgetAlert } from './budget.service'

export type Sound = BudgetAlert['status'] | 'MILESTONE' | 'COMPLETION'
export type AudioAvailability = 'inactive' | 'ready' | 'unsupported' | 'failed'

// Short non-musical UI signals. Each pulse fades to silence before the next one.
const signals: Record<Sound, number[]> = {
  MILESTONE: [610, 925],
  COMPLETION: [570, 815, 1120],
  APPROACHING_LIMIT: [520, 650],
  LIMIT_REACHED: [780, 780],
  EXCEEDED: [880, 640, 880],
}

export function createAlertSound(report: (state: AudioAvailability) => void) {
  let context: AudioContext | undefined
  let celebrating = false
  let active = new Set<OscillatorNode>()
  function stop() {
    for (const node of active) {
      node.onended = null
      try { node.stop(); node.disconnect() } catch { /* already finished */ }
    }
    active = new Set()
  }
  async function activate() {
    if (typeof AudioContext === 'undefined') { report('unsupported'); return false }
    try {
      const audio = context ??= new AudioContext()
      audio.onstatechange = () => {
        if (context !== audio) return
        if (audio.state !== 'running') stop()
        report(audio.state === 'running' ? 'ready' : 'inactive')
      }
      if (audio.state !== 'running') await audio.resume()
      if (context !== audio) return false
      report(audio.state === 'running' ? 'ready' : 'inactive')
      return audio.state === 'running'
    } catch { report('failed'); return false }
  }
  function play(kind: Sound, volume: number) {
    if (!context || context.state !== 'running' || !volume) return
    if (active.size && celebrating && (kind === 'EXCEEDED' || kind === 'LIMIT_REACHED')) stop()
    if (active.size) return
    celebrating = kind === 'MILESTONE' || kind === 'COMPLETION'
    try {
      const audio = context
      const start = audio.currentTime
      const nodes = active
      signals[kind].forEach((frequency, i) => {
        const at = start + i * 0.18
        const node = audio.createOscillator()
        const gain = audio.createGain()
        node.frequency.value = frequency
        gain.gain.setValueAtTime(0, at)
        gain.gain.linearRampToValueAtTime(0.12 * volume / 100, at + 0.015)
        gain.gain.linearRampToValueAtTime(0, at + 0.15)
        node.connect(gain)
        gain.connect(audio.destination)
        nodes.add(node)
        node.onended = () => { nodes.delete(node); node.disconnect(); gain.disconnect() }
        node.start(at)
        node.stop(at + 0.16)
      })
    } catch { stop(); report('failed') }
  }
  function dispose() {
    stop()
    const old = context
    context = undefined
    if (old) {
      old.onstatechange = null
      void old.close().catch(() => undefined)
    }
  }
  return { activate, play, stop, dispose }
}
