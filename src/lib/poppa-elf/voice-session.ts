/**
 * A live voice call with Poppa Elf over the OpenAI Realtime API, in the browser.
 *
 * The browser makes a WebRTC offer and sends it to our server, which starts the
 * call with OpenAI using the server's key and session config. Audio flows
 * directly over WebRTC (with echo cancellation, so you can talk over him).
 * Events, transcripts and tool calls travel on the "oai-events" data channel;
 * tool calls are run by our server and the results sent back to the model.
 *
 * Mirrors ios/SantaTracker/PoppaElf/VoiceSession.swift so both apps behave the same.
 */

export type VoiceStatus = 'connecting' | 'listening' | 'hearing' | 'thinking' | 'talking' | 'ended'

/** Why a call couldn't start or ended early, so the UI can offer the right help */
export type VoiceFailure = 'mic-denied' | 'mic-missing' | 'mic-busy' | 'unsupported' | 'rate-limited' | 'connection' | 'server'

export type VoiceEvent =
  | { type: 'status'; status: VoiceStatus }
  | { type: 'userTranscript'; id: string; text: string }
  | { type: 'assistantDelta'; id: string; text: string }
  | { type: 'toolCall'; name: string }
  | { type: 'secondsLeft'; seconds: number }
  | { type: 'failed'; reason: VoiceFailure; message: string }

export interface PriorMessage {
  role: 'user' | 'assistant'
  content: string
}

export const GREETING_PROMPT = 'Hello! Please introduce yourself with a warm, friendly greeting.'

const TOOL_FALLBACK = 'The flight records are a bit frosty right now. Try asking another way.'
/** Hang up after this long with nobody talking */
const IDLE_TIMEOUT_MS = 45_000
/** Seconds left when Poppa Elf starts his goodbye, early enough to finish before the server's own hang-up */
const SIGN_OFF_AT_SECONDS = 35

export const FAILURE_MESSAGES: Record<VoiceFailure, string> = {
  'mic-denied': "Poppa Elf can't hear you without the microphone.",
  'mic-missing': "Poppa Elf couldn't find a microphone on this device.",
  'mic-busy': 'Another app is using the microphone. Close it and try again.',
  unsupported: "This browser can't make calls to the North Pole. Try Safari or Chrome.",
  'rate-limited': 'Poppa Elf needs a little cocoa break. Try again soon!',
  connection: 'Lost the connection to the North Pole. Try again in a moment.',
  server: "Poppa Elf's radio is a little frosty. Try again in a moment.",
}

interface FunctionCallItem {
  type: 'function_call'
  call_id: string
  name: string
  arguments: string
}

type ServerEvent = { type: string; [key: string]: unknown }

/** True when this browser has what a call needs (WebRTC, a mic API, and a secure page) */
export function voiceSupported(): boolean {
  if (typeof window === 'undefined') return false
  return window.isSecureContext && typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

/**
 * In-app browsers (Instagram, Facebook, TikTok...) often block the mic or never
 * show the permission prompt, so we suggest opening the page in a real browser.
 */
export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  return /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|Snapchat|LinkedInApp|Line\/|MicroMessenger|Pinterest|Twitter/i.test(
    navigator.userAgent
  )
}

/** The mic permission if the browser will tell us without prompting; null when it won't */
export async function microphonePermission(): Promise<PermissionState | null> {
  try {
    const status = await navigator.permissions?.query({ name: 'microphone' as PermissionName })
    return status?.state ?? null
  } catch {
    return null
  }
}

/** A random id kept in this browser, used for per-device rate limits and OpenAI's safety identifier */
function deviceId(): string | null {
  try {
    const key = 'poppa-elf-device-id'
    let id = localStorage.getItem(key)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(key, id)
    }
    return id
  } catch {
    return null
  }
}

export class PoppaElfVoiceSession {
  status: VoiceStatus = 'connecting'

  private pc: RTCPeerConnection | null = null
  private dc: RTCDataChannel | null = null
  private mic: MediaStream | null = null
  private audio: HTMLAudioElement | null = null
  private wakeLock: WakeLockSentinel | null = null
  /** Measures how loud Poppa Elf is, so his portrait's mouth can follow along */
  private audioContext: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private levelBuffer: Uint8Array<ArrayBuffer> | null = null
  private toolToken: string | null = null
  private capTimer: ReturnType<typeof setInterval> | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private iceGraceTimer: ReturnType<typeof setTimeout> | null = null
  /** The goodbye response is underway; the call ends when its audio finishes */
  private isSigningOff = false
  /** A goodbye is due but Poppa Elf or the child is mid-turn; sent at the next quiet moment */
  private pendingSignOff = false
  /** The goodbye response.create was sent and we're waiting for its response.created */
  private awaitingGoodbye = false

  constructor(
    private readonly onEvent: (event: VoiceEvent) => void,
    /** Recent text-chat turns, so Poppa Elf knows what was already said */
    private readonly priorConversation: PriorMessage[] = []
  ) {}

  /**
   * Starts the call. Call this straight from a tap or click: the mic prompt and
   * audio playback both need a user gesture on mobile browsers.
   */
  async start(): Promise<void> {
    this.setStatus('connecting')
    if (!voiceSupported()) {
      this.fail('unsupported')
      return
    }

    // Unlock playback inside the gesture; the remote stream is attached later
    const audio = new Audio()
    audio.autoplay = true
    audio.setAttribute('playsinline', '')
    this.audio = audio
    audio.play().catch(() => {})
    this.startLevelMeter()

    try {
      this.mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ''
      this.fail(name === 'NotFoundError' || name === 'OverconstrainedError' ? 'mic-missing' : name === 'NotReadableError' ? 'mic-busy' : 'mic-denied')
      return
    }
    if (this.isEnded()) {
      // Hung up while the permission prompt was open
      this.releaseMedia()
      return
    }

    try {
      const pc = new RTCPeerConnection()
      this.pc = pc
      pc.ontrack = (event) => {
        audio.srcObject = event.streams[0]
        audio.play().catch(() => {})
        this.meter(event.streams[0])
      }
      pc.oniceconnectionstatechange = () => this.iceStateChanged(pc.iceConnectionState)

      const track = this.mic.getAudioTracks()[0]
      pc.addTrack(track, this.mic)

      const dc = pc.createDataChannel('oai-events')
      this.dc = dc
      dc.onopen = () => this.channelOpened()
      dc.onmessage = (message) => {
        try {
          this.handle(JSON.parse(message.data))
        } catch {
          // Ignore anything that isn't JSON
        }
      }

      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)

      const response = await fetch('/api/poppa-elf/realtime-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sdp: offer.sdp, deviceId: deviceId() }),
      })
      if (response.status === 429) {
        this.fail('rate-limited')
        return
      }
      const session = await response.json().catch(() => null)
      if (!response.ok || !session?.sdp) {
        this.fail('server')
        return
      }
      if (this.isEnded()) return

      this.toolToken = session.toolToken
      await pc.setRemoteDescription({ type: 'answer', sdp: session.sdp })
      this.startSessionCap(session.maxSessionSeconds)
      this.keepScreenOn()
    } catch (error) {
      console.error('[Poppa Elf Voice] Failed to start', error)
      this.fail('server')
    }
  }

  /** Re-reads the status after an await (the call may have been hung up meanwhile) */
  private isEnded(): boolean {
    return this.status === 'ended'
  }

  stop(): void {
    if (this.capTimer) clearInterval(this.capTimer)
    if (this.idleTimer) clearTimeout(this.idleTimer)
    if (this.iceGraceTimer) clearTimeout(this.iceGraceTimer)
    this.capTimer = this.idleTimer = this.iceGraceTimer = null
    this.dc?.close()
    this.pc?.close()
    this.dc = null
    this.pc = null
    this.releaseMedia()
    this.setStatus('ended')
  }

  private releaseMedia() {
    this.mic?.getTracks().forEach((track) => track.stop())
    this.mic = null
    if (this.audio) {
      this.audio.pause()
      this.audio.srcObject = null
      this.audio = null
    }
    this.wakeLock?.release().catch(() => {})
    this.wakeLock = null
    this.audioContext?.close().catch(() => {})
    this.audioContext = null
    this.analyser = null
    this.levelBuffer = null
  }

  /**
   * Creates the audio meter inside the tap, since browsers only let an
   * AudioContext run once the user has interacted. It only listens; the
   * <audio> element does the playing.
   */
  private startLevelMeter() {
    try {
      const context = new AudioContext()
      context.resume().catch(() => {})
      const analyser = context.createAnalyser()
      analyser.fftSize = 512
      this.audioContext = context
      this.analyser = analyser
      this.levelBuffer = new Uint8Array(analyser.fftSize)
    } catch {
      // No Web Audio: the portrait falls back to flapping on a timer
    }
  }

  private meter(stream: MediaStream | undefined) {
    if (!stream || !this.audioContext || !this.analyser) return
    try {
      this.audioContext.createMediaStreamSource(stream).connect(this.analyser)
    } catch {
      this.analyser = null
    }
  }

  /** How loud Poppa Elf is right now, 0..1 (RMS), or null if it can't be measured */
  outputLevel(): number | null {
    if (!this.analyser || !this.levelBuffer) return null
    this.analyser.getByteTimeDomainData(this.levelBuffer)
    let sum = 0
    for (const sample of this.levelBuffer) {
      const centered = (sample - 128) / 128
      sum += centered * centered
    }
    return Math.sqrt(sum / this.levelBuffer.length)
  }

  /** Keeps a phone from dimming and locking mid-call, where supported */
  private async keepScreenOn() {
    try {
      this.wakeLock = (await navigator.wakeLock?.request('screen')) ?? null
    } catch {
      // Not supported or not allowed; the call still works
    }
  }

  // Session cap and idle hang-up

  private startSessionCap(seconds: number) {
    let remaining = seconds
    this.onEvent({ type: 'secondsLeft', seconds: remaining })
    this.capTimer = setInterval(() => {
      remaining -= 1
      this.onEvent({ type: 'secondsLeft', seconds: Math.max(0, remaining) })
      // <= so a cap at or under SIGN_OFF_AT_SECONDS still gets a goodbye; signOff() is idempotent
      if (remaining <= SIGN_OFF_AT_SECONDS) this.signOff()
      if (remaining <= 0) this.stop()
    }, 1000)
  }

  private resetIdleTimer() {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => {
      if (this.status === 'listening') this.signOff()
    }, IDLE_TIMEOUT_MS)
  }

  /** Poppa Elf says a short goodbye, then the call ends once he's done talking */
  private signOff() {
    if (this.isSigningOff || this.awaitingGoodbye || this.status === 'ended') return
    // A second response.create during an active one is rejected, so only
    // ask for the goodbye when nobody is talking and no tool call is running
    if (this.status !== 'listening') {
      this.pendingSignOff = true
      return
    }
    this.pendingSignOff = false
    this.awaitingGoodbye = true
    this.send({
      type: 'response.create',
      response: {
        instructions:
          'Say a warm, very short goodbye in one or two sentences: you need to go have a cocoa break with the reindeer, and they can come back and talk any time.',
      },
    })
  }

  // Data channel events

  private send(event: object) {
    if (this.dc?.readyState === 'open') this.dc.send(JSON.stringify(event))
  }

  private sendUserText(text: string) {
    this.send({
      type: 'conversation.item.create',
      item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
    })
  }

  private channelOpened() {
    if (this.priorConversation.length === 0) {
      // Same opening as the text chat, so Poppa Elf says hello first
      this.sendUserText(GREETING_PROMPT)
    } else {
      const transcript = this.priorConversation
        .slice(-6)
        .map((message) => `${message.role === 'user' ? 'Child' : 'Poppa Elf'}: ${message.content}`)
        .join('\n')
      this.sendUserText(
        `(We were just texting. Here's what was said:\n${transcript}\nNow I've switched to talking out loud. Say a quick one-sentence hello and invite me to ask something.)`
      )
    }
    this.send({ type: 'response.create' })
    this.setStatus('thinking')
  }

  private handle(event: ServerEvent) {
    switch (event.type) {
      case 'input_audio_buffer.speech_started':
        this.setStatus('hearing')
        if (this.idleTimer) clearTimeout(this.idleTimer)
        break
      case 'input_audio_buffer.speech_stopped':
        this.setStatus('thinking')
        break
      case 'conversation.item.input_audio_transcription.completed':
        this.onEvent({ type: 'userTranscript', id: String(event.item_id), text: String(event.transcript ?? '').trim() })
        break
      case 'response.output_audio_transcript.delta':
        this.setStatus('talking')
        this.onEvent({ type: 'assistantDelta', id: String(event.item_id), text: String(event.delta ?? '') })
        break
      case 'output_audio_buffer.stopped':
        if (this.isSigningOff) {
          this.stop()
        } else if (this.status === 'talking') {
          this.setStatus('listening')
          this.resetIdleTimer()
        }
        break
      case 'response.done':
        this.responseDone((event.response ?? {}) as { output?: Array<{ type: string }> })
        break
      case 'response.created':
        if (this.awaitingGoodbye) {
          this.awaitingGoodbye = false
          this.isSigningOff = true
        }
        break
      case 'error': {
        const error = event.error as { code?: string; message?: string } | undefined
        console.error('[Poppa Elf Voice] Realtime error:', error?.message ?? event)
        if (this.awaitingGoodbye && error?.code === 'conversation_already_has_active_response') {
          // Lost the race with another response; try again at the next quiet moment
          this.awaitingGoodbye = false
          this.pendingSignOff = true
        }
        break
      }
    }
  }

  private responseDone(response: { output?: Array<{ type: string }> }) {
    const calls = (response.output ?? []).filter((item): item is FunctionCallItem => item.type === 'function_call')
    if (calls.length > 0) {
      this.runTools(calls)
      return
    }
    if (this.status === 'thinking') {
      // A response with no audio (or audio already finished) goes straight back to listening
      this.setStatus('listening')
      this.resetIdleTimer()
    }
  }

  private async runTools(calls: FunctionCallItem[]) {
    this.setStatus('thinking')
    for (const call of calls) {
      this.onEvent({ type: 'toolCall', name: call.name })
      const output = await this.runTool(call.name, call.arguments)
      this.send({
        type: 'conversation.item.create',
        item: { type: 'function_call_output', call_id: call.call_id, output },
      })
    }
    this.send({ type: 'response.create' })
  }

  private async runTool(name: string, args: string): Promise<string> {
    try {
      const response = await fetch('/api/poppa-elf/tool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.toolToken ?? ''}` },
        body: JSON.stringify({ name, arguments: args }),
        signal: AbortSignal.timeout(20_000),
      })
      const data = await response.json()
      return data.output ?? data.error ?? TOOL_FALLBACK
    } catch {
      return TOOL_FALLBACK
    }
  }

  private setStatus(status: VoiceStatus) {
    if (this.status === status) return
    this.status = status
    this.onEvent({ type: 'status', status })
    if (status === 'listening' && this.pendingSignOff) this.signOff()
  }

  /**
   * "disconnected" often recovers by itself (a Wi-Fi blip, switching to cellular),
   * so only give up if it hasn't come back after a few seconds. "failed" is final.
   */
  private iceStateChanged(state: RTCIceConnectionState) {
    if (this.status === 'ended') return
    switch (state) {
      case 'failed':
        this.fail('connection')
        break
      case 'disconnected':
        if (this.iceGraceTimer) return
        this.iceGraceTimer = setTimeout(() => {
          if (this.status !== 'ended') this.fail('connection')
        }, 5000)
        break
      case 'connected':
      case 'completed':
        if (this.iceGraceTimer) clearTimeout(this.iceGraceTimer)
        this.iceGraceTimer = null
        break
    }
  }

  private fail(reason: VoiceFailure) {
    // A request or WebRTC step can reject after the user hung up; that's not a failure
    if (this.isEnded()) return
    this.onEvent({ type: 'failed', reason, message: FAILURE_MESSAGES[reason] })
    this.stop()
  }
}
