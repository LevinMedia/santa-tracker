/**
 * Sound effects for the Poppa Elf drawer.
 *
 * Uses one shared AudioContext rather than <audio> elements: mobile browsers
 * only let a sound start from a tap, but once the tap that opens the drawer has
 * started the context, later sounds (the ring, incoming messages) can play too.
 * Sounds are a nicety, so anything that goes wrong here just means silence.
 */

const FILES = {
  startup: '/sounds/poppa-elf/startup.mp3',
  shutdown: '/sounds/poppa-elf/shutdown.mp3',
  incomingCall: '/sounds/poppa-elf/incoming-call.mp3',
  startChat: '/sounds/poppa-elf/start-chat.mp3',
  hangUp: '/sounds/poppa-elf/hang-up.mp3',
  messageSent: '/sounds/poppa-elf/message-sent.mp3',
  messageReceived: '/sounds/poppa-elf/message-received.mp3',
}

export type SoundName = keyof typeof FILES

const VOLUME = 0.6
/** Silence between rings */
const RING_PAUSE_SECONDS = 1
/** A sound that takes longer than this to load has missed its moment */
const TOO_LATE_MS = 1500

let context: AudioContext | null = null
let output: GainNode | null = null
const files = new Map<SoundName, Promise<ArrayBuffer>>()
const buffers = new Map<SoundName, Promise<AudioBuffer>>()
const playing = new Set<AudioBufferSourceNode>()
/** Bumped by stopSounds() so sounds still loading don't start afterwards */
let generation = 0
/** Settles when the latest one-off sound has finished, so the ring can wait its turn */
let lastSound: Promise<void> = Promise.resolve()

function fetchFile(name: SoundName): Promise<ArrayBuffer> {
  let file = files.get(name)
  if (!file) {
    file = fetch(FILES[name]).then((response) => {
      if (!response.ok) throw new Error(`Sound failed to load: ${response.status}`)
      return response.arrayBuffer()
    })
    files.set(name, file)
    // Forget failures so the next play tries again
    file.catch(() => files.delete(name))
  }
  return file
}

/** Creates or wakes the context. Must run synchronously from the tap the first time. */
function wakeContext(): { context: AudioContext; ready: Promise<void> } {
  if (!context) {
    context = new AudioContext()
    output = context.createGain()
    output.gain.value = VOLUME
    output.connect(context.destination)
  }
  return { context, ready: context.state === 'running' ? Promise.resolve() : context.resume() }
}

function loadBuffer(context: AudioContext, name: SoundName): Promise<AudioBuffer> {
  let buffer = buffers.get(name)
  if (!buffer) {
    // decodeAudioData takes ownership of the bytes, so give it a copy
    buffer = fetchFile(name).then((bytes) => context.decodeAudioData(bytes.slice(0)))
    buffers.set(name, buffer)
    buffer.catch(() => buffers.delete(name))
  }
  return buffer
}

/** Starts a sound now; the promise settles once it has finished or been stopped */
function startSource(context: AudioContext, buffer: AudioBuffer, loop = false) {
  const source = context.createBufferSource()
  source.buffer = buffer
  source.loop = loop
  source.connect(output!)
  const ended = new Promise<void>((resolve) => {
    source.onended = () => {
      playing.delete(source)
      resolve()
    }
  })
  playing.add(source)
  source.start()
  return { source, ended }
}

/** Downloads the sounds ahead of time so the first ones play without a delay */
export function preloadSounds() {
  for (const name of Object.keys(FILES) as SoundName[]) fetchFile(name).catch(() => {})
}

/** Plays a sound once */
export function playSound(name: SoundName) {
  const startedIn = generation
  const askedAt = Date.now()
  const play = async () => {
    const { context, ready } = wakeContext()
    const [buffer] = await Promise.all([loadBuffer(context, name), ready])
    if (startedIn !== generation || Date.now() - askedAt > TOO_LATE_MS) return
    await startSource(context, buffer).ended
  }
  lastSound = play().catch(() => {})
}

/** Stops everything, including sounds that are still loading */
export function stopSounds() {
  generation += 1
  for (const source of playing) source.stop()
}

/** Rings until the returned function is called, starting once any current sound has finished */
export function startRinging(): () => void {
  let stopped = false
  let source: AudioBufferSourceNode | null = null

  const ring = async () => {
    const { context, ready } = wakeContext()
    const [buffer] = await Promise.all([loadBuffer(context, 'incomingCall'), ready, lastSound])
    if (stopped) return
    // Put the pause inside the loop so the browser keeps time, not a timer
    const withPause = context.createBuffer(
      buffer.numberOfChannels,
      buffer.length + Math.round(RING_PAUSE_SECONDS * buffer.sampleRate),
      buffer.sampleRate
    )
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      withPause.copyToChannel(buffer.getChannelData(channel), channel)
    }
    source = startSource(context, withPause, true).source
  }
  ring().catch(() => {})

  return () => {
    stopped = true
    source?.stop()
  }
}
