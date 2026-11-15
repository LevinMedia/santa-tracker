'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

type Status = 'idle' | 'connecting' | 'listening' | 'thinking' | 'talking' | 'ended'

interface TranscriptLine {
  id: string
  role: 'user' | 'assistant' | 'tool'
  text: string
}

interface FunctionCallItem {
  type: 'function_call'
  call_id: string
  name: string
  arguments: string
}

const GREETING_PROMPT = 'Hello! Please introduce yourself with a warm, friendly greeting.'

/**
 * Browser version of the iOS voice loop, for tuning the prompt and voice and
 * checking the kid-safety rules before the native client exists.
 */
export default function VoiceTestClient() {
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  const [lines, setLines] = useState<TranscriptLine[]>([])
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)

  const pcRef = useRef<RTCPeerConnection | null>(null)
  const dcRef = useRef<RTCDataChannel | null>(null)
  const micRef = useRef<MediaStream | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const toolTokenRef = useRef<string | null>(null)
  const capTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const upsertLine = useCallback((id: string, role: TranscriptLine['role'], text: string, append = false) => {
    setLines(prev => {
      const index = prev.findIndex(line => line.id === id)
      if (index === -1) return [...prev, { id, role, text }]
      const next = [...prev]
      next[index] = { ...next[index], text: append ? next[index].text + text : text }
      return next
    })
  }, [])

  const send = useCallback((event: object) => {
    const dc = dcRef.current
    if (dc?.readyState === 'open') dc.send(JSON.stringify(event))
  }, [])

  const hangUp = useCallback(() => {
    if (capTimerRef.current) clearInterval(capTimerRef.current)
    capTimerRef.current = null
    dcRef.current?.close()
    pcRef.current?.close()
    micRef.current?.getTracks().forEach(track => track.stop())
    dcRef.current = null
    pcRef.current = null
    micRef.current = null
    setSecondsLeft(null)
    setStatus('ended')
  }, [])

  useEffect(() => hangUp, [hangUp])

  const runToolCalls = useCallback(
    async (calls: FunctionCallItem[]) => {
      setStatus('thinking')
      for (const call of calls) {
        upsertLine(`tool-${call.call_id}`, 'tool', `🔧 ${call.name}(${call.arguments})`)
        let output: string
        try {
          const response = await fetch('/api/poppa-elf/tool', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${toolTokenRef.current}`,
            },
            body: JSON.stringify({ name: call.name, arguments: call.arguments }),
          })
          const data = await response.json()
          output = data.output ?? data.error ?? 'No result'
        } catch {
          output = 'The flight records are a bit frosty right now. Try asking another way.'
        }
        send({
          type: 'conversation.item.create',
          item: { type: 'function_call_output', call_id: call.call_id, output },
        })
      }
      send({ type: 'response.create' })
    },
    [send, upsertLine]
  )

  const handleServerEvent = useCallback(
    (event: { type: string; [key: string]: unknown }) => {
      switch (event.type) {
        case 'input_audio_buffer.speech_started':
          setStatus('listening')
          break
        case 'input_audio_buffer.speech_stopped':
          setStatus('thinking')
          break
        case 'conversation.item.input_audio_transcription.completed':
          upsertLine(`user-${event.item_id}`, 'user', String(event.transcript ?? '').trim())
          break
        case 'response.output_audio_transcript.delta':
          setStatus('talking')
          upsertLine(`assistant-${event.item_id}`, 'assistant', String(event.delta ?? ''), true)
          break
        case 'response.done': {
          const response = event.response as { output?: Array<{ type: string }>; status?: string }
          const calls = (response.output ?? []).filter(
            (item): item is FunctionCallItem => item.type === 'function_call'
          )
          if (calls.length > 0) {
            runToolCalls(calls)
          } else {
            setStatus('listening')
          }
          break
        }
        case 'error':
          console.error('[Voice test] Realtime error', event)
          setError(JSON.stringify(event.error ?? event))
          break
      }
    },
    [runToolCalls, upsertLine]
  )

  const start = useCallback(async () => {
    setError(null)
    setLines([])
    setStatus('connecting')

    try {
      const pc = new RTCPeerConnection()
      pcRef.current = pc

      const audio = audioRef.current!
      pc.ontrack = event => {
        audio.srcObject = event.streams[0]
      }

      const mic = await navigator.mediaDevices.getUserMedia({ audio: true })
      micRef.current = mic
      pc.addTrack(mic.getTracks()[0], mic)

      const dc = pc.createDataChannel('oai-events')
      dcRef.current = dc
      dc.onmessage = message => handleServerEvent(JSON.parse(message.data))
      dc.onopen = () => {
        // Same opening as the text chat, so Poppa Elf says hello first
        send({
          type: 'conversation.item.create',
          item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: GREETING_PROMPT }] },
        })
        send({ type: 'response.create' })
      }

      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)

      const response = await fetch('/api/poppa-elf/realtime-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sdp: offer.sdp, deviceId: 'voice-test-browser' }),
      })
      const session = await response.json()
      if (!response.ok) throw new Error(session.error || `Session failed (${response.status})`)

      toolTokenRef.current = session.toolToken
      await pc.setRemoteDescription({ type: 'answer', sdp: session.sdp })

      let remaining = session.maxSessionSeconds as number
      setSecondsLeft(remaining)
      capTimerRef.current = setInterval(() => {
        remaining -= 1
        setSecondsLeft(remaining)
        if (remaining <= 0) hangUp()
      }, 1000)
    } catch (err) {
      console.error('[Voice test] Failed to start', err)
      setError(err instanceof Error ? err.message : String(err))
      hangUp()
    }
  }, [handleServerEvent, hangUp, send])

  const isActive = status !== 'idle' && status !== 'ended'

  return (
    <div className="min-h-screen bg-black text-[#33ff33] font-mono p-6 max-w-2xl mx-auto">
      <h1 className="text-lg tracking-widest uppercase mb-1">Poppa Elf Voice Test</h1>
      <p className="text-xs opacity-70 mb-6">
        Realtime voice over WebRTC, same server routes the iOS app uses. Talk any time; talking over him interrupts.
      </p>

      <div className="flex items-center gap-4 mb-6">
        <button
          type="button"
          onClick={isActive ? hangUp : start}
          className="px-4 py-2 border border-[#33ff33] uppercase tracking-[0.15em] hover:bg-[#33ff33] hover:text-black"
        >
          {isActive ? 'Hang up' : 'Start talking to Poppa Elf'}
        </button>
        <span className="uppercase text-sm">{status}</span>
        {secondsLeft !== null && <span className="text-xs opacity-70">{secondsLeft}s left</span>}
      </div>

      {error && <pre className="text-red-400 text-xs whitespace-pre-wrap mb-4">{error}</pre>}

      <div className="space-y-3">
        {lines.map(line => (
          <div key={line.id} className={line.role === 'tool' ? 'text-xs opacity-60' : ''}>
            <span className="opacity-60">
              {line.role === 'user' ? 'YOU' : line.role === 'assistant' ? 'POPPA ELF' : 'TOOL'} &gt;{' '}
            </span>
            {line.text}
          </div>
        ))}
      </div>

      <audio ref={audioRef} autoPlay />
    </div>
  )
}
