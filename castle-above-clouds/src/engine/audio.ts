import type { WeatherPreset } from '../sql/types'

const MUTE_STORAGE_KEY = 'cac_audio_muted_v1'
const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]

/**
 * Zero-asset Procedural Web Audio Soundscape & SFX Synthesizer.
 * Generates gentle mountain wind, storm rain/thunder, ethereal aurora pad,
 * and tactile chime/magic SFX with browser-autoplay-safe lazy initialization.
 */
export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private windFilter: BiquadFilterNode | null = null
  private windGain: GainNode | null = null
  private rainFilter: BiquadFilterNode | null = null
  private rainGain: GainNode | null = null
  private padGain: GainNode | null = null
  private noiseBuf: AudioBuffer | null = null
  private thunderTimer: ReturnType<typeof setInterval> | null = null
  private weather: WeatherPreset = 'moonlit'
  private muted = false
  private started = false
  private noteIdx = 0

  constructor() {
    try {
      if (typeof localStorage !== 'undefined') {
        this.muted = localStorage.getItem(MUTE_STORAGE_KEY) === '1'
      }
    } catch {
      this.muted = false
    }
  }

  isMuted(): boolean {
    return this.muted
  }

  isRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running')
  }

  setMuted(nextMuted: boolean) {
    this.muted = nextMuted
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MUTE_STORAGE_KEY, nextMuted ? '1' : '0')
      }
    } catch {
      // ignore storage failure
    }
    if (!nextMuted) {
      this.unlock()
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime
      this.masterGain.gain.cancelScheduledValues(now)
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now)
      this.masterGain.gain.linearRampToValueAtTime(nextMuted ? 0 : 0.32, now + 0.2)
    }
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted)
    return this.muted
  }

  /** Must be called from a user interaction event so browsers allow AudioContext playback */
  unlock(): boolean {
    if (typeof window === 'undefined') return false
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return false

    if (!this.ctx) {
      try {
        this.ctx = new Ctor()
        this.setupAmbientGraph(this.ctx)
      } catch {
        this.ctx = null
        return false
      }
    }
    if (this.ctx.state === 'running') {
      this.started = true
      this.applyWeatherMix()
      return true
    }
    if (this.ctx.state !== 'closed') {
      const ctxRef = this.ctx
      void ctxRef
        .resume()
        .then(() => {
          if (this.ctx === ctxRef && ctxRef.state === 'running') {
            this.started = true
            this.applyWeatherMix()
          }
        })
        .catch(() => {
          // Autoplay or iOS interruption — keep retrying on the next user gesture
        })
    }
    return false
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let b0 = 0
    let b1 = 0
    let b2 = 0
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1
      b0 = 0.997 * b0 + white * 0.029
      b1 = 0.985 * b1 + white * 0.032
      b2 = 0.95 * b2 + white * 0.048
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.55
    }
    return buffer
  }

  private setupAmbientGraph(ctx: AudioContext) {
    this.masterGain = ctx.createGain()
    this.masterGain.gain.value = this.muted ? 0 : 0.32
    this.masterGain.connect(ctx.destination)

    const noiseBuf = this.createNoiseBuffer(ctx, 4)
    this.noiseBuf = noiseBuf

    // 1. Mountain Breeze Layer
    const windSrc = ctx.createBufferSource()
    windSrc.buffer = noiseBuf
    windSrc.loop = true
    this.windFilter = ctx.createBiquadFilter()
    this.windFilter.type = 'lowpass'
    this.windFilter.frequency.value = 340
    this.windFilter.Q.value = 1.2
    this.windGain = ctx.createGain()
    this.windGain.gain.value = 0.14
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.masterGain)
    windSrc.start()

    // 2. Storm Rain Hiss Layer
    const rainSrc = ctx.createBufferSource()
    rainSrc.buffer = noiseBuf
    rainSrc.loop = true
    this.rainFilter = ctx.createBiquadFilter()
    this.rainFilter.type = 'bandpass'
    this.rainFilter.frequency.value = 1750
    this.rainFilter.Q.value = 0.8
    this.rainGain = ctx.createGain()
    this.rainGain.gain.value = 0.0
    rainSrc.connect(this.rainFilter).connect(this.rainGain).connect(this.masterGain)
    rainSrc.start()

    // 3. Ethereal Aurora / Eclipse Harmonic Pad
    const osc1 = ctx.createOscillator()
    const osc2 = ctx.createOscillator()
    osc1.type = 'sine'
    osc2.type = 'triangle'
    osc1.frequency.value = 220 // A3
    osc2.frequency.value = 330.6 // slightly detuned E4
    const padFilter = ctx.createBiquadFilter()
    padFilter.type = 'lowpass'
    padFilter.frequency.value = 620
    this.padGain = ctx.createGain()
    this.padGain.gain.value = 0.0
    osc1.connect(padFilter)
    osc2.connect(padFilter)
    padFilter.connect(this.padGain).connect(this.masterGain)
    osc1.start()
    osc2.start()

    // Periodic distant thunder rumble when weather is storm
    this.thunderTimer = setInterval(() => {
      if (this.weather === 'storm' && !this.muted && this.ctx && this.ctx.state === 'running') {
        if (Math.random() < 0.45) this.playThunderRumble()
      }
    }, 8500)
  }

  setWeather(preset: WeatherPreset) {
    this.weather = preset
    this.applyWeatherMix()
  }

  private applyWeatherMix() {
    if (!this.ctx || !this.windFilter || !this.windGain || !this.rainGain || !this.padGain) return
    const now = this.ctx.currentTime
    const ramp = (param: AudioParam, target: number, dur = 1.2) => {
      param.cancelScheduledValues(now)
      param.setValueAtTime(param.value, now)
      param.linearRampToValueAtTime(target, now + dur)
    }

    switch (this.weather) {
      case 'storm':
        ramp(this.windFilter.frequency, 520)
        ramp(this.windGain.gain, 0.26)
        ramp(this.rainGain.gain, 0.2)
        ramp(this.padGain.gain, 0.0)
        break
      case 'aurora':
      case 'eclipse':
        ramp(this.windFilter.frequency, 310)
        ramp(this.windGain.gain, 0.11)
        ramp(this.rainGain.gain, 0.0)
        ramp(this.padGain.gain, 0.045)
        break
      case 'snow':
        ramp(this.windFilter.frequency, 620)
        ramp(this.windGain.gain, 0.17)
        ramp(this.rainGain.gain, 0.02)
        ramp(this.padGain.gain, 0.015)
        break
      default:
        ramp(this.windFilter.frequency, 340)
        ramp(this.windGain.gain, 0.13)
        ramp(this.rainGain.gain, 0.0)
        ramp(this.padGain.gain, 0.0)
        break
    }
  }

  private playTone(
    freq: number,
    dur: number,
    opts: { type?: OscillatorType; gain?: number; delay?: number; slideTo?: number } = {},
  ) {
    if (this.muted) return
    if (!this.started || this.ctx?.state !== 'running') this.unlock()
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return

    const now = this.ctx.currentTime + (opts.delay ?? 0)
    const osc = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    osc.type = opts.type ?? 'sine'
    osc.frequency.setValueAtTime(freq, now)
    if (opts.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(opts.slideTo, now + dur)
    }
    const peak = opts.gain ?? 0.22
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(peak, now + 0.015)
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur)
    osc.connect(g).connect(this.masterGain)
    osc.start(now)
    osc.stop(now + dur + 0.02)
  }

  private playThunderRumble() {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return
    const now = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(115, now)
    filter.frequency.exponentialRampToValueAtTime(42, now + 2.4)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.001, now)
    g.gain.linearRampToValueAtTime(0.32, now + 0.18)
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.5)
    src.connect(filter).connect(g).connect(this.masterGain)
    const maxOffset = Math.max(0, this.noiseBuf.duration - 2.6)
    src.start(now, Math.random() * maxOffset, 2.55)
  }

  playPlace() {
    const freq = PENTATONIC_HZ[this.noteIdx++ % PENTATONIC_HZ.length]
    this.playTone(freq, 0.22, { type: 'triangle', gain: 0.2 })
    this.playTone(freq * 1.5, 0.18, { type: 'sine', gain: 0.1, delay: 0.04 })
  }

  playDelete() {
    this.playTone(320, 0.16, { type: 'sine', gain: 0.14, slideTo: 180 })
  }

  playLantern() {
    this.playTone(880, 0.26, { type: 'sine', gain: 0.16 })
    this.playTone(1318.5, 0.34, { type: 'sine', gain: 0.14, delay: 0.08 })
  }

  playSpellCast() {
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((f, i) => {
      this.playTone(f, 0.28, { type: 'triangle', gain: 0.16, delay: i * 0.055 })
    })
  }

  playTriggerFire() {
    this.playTone(740, 0.18, { type: 'sine', gain: 0.11 })
    this.playTone(987.77, 0.22, { type: 'sine', gain: 0.09, delay: 0.05 })
  }

  playBlitzTick(urgent = false) {
    this.playTone(urgent ? 980 : 660, 0.08, { type: 'square', gain: urgent ? 0.1 : 0.06 })
  }

  playFanfare() {
    const chord = [523.25, 659.25, 783.99, 1046.5]
    chord.forEach((f, i) => {
      this.playTone(f, 0.55, { type: 'triangle', gain: 0.16, delay: i * 0.09 })
    })
  }

  dispose() {
    if (this.thunderTimer) {
      clearInterval(this.thunderTimer)
      this.thunderTimer = null
    }
    this.started = false
    this.noiseBuf = null
    this.masterGain = null
    this.windFilter = null
    this.windGain = null
    this.rainFilter = null
    this.rainGain = null
    this.padGain = null
    if (this.ctx) {
      const ctxRef = this.ctx
      this.ctx = null
      void ctxRef.close().catch(() => {})
    }
  }
}
