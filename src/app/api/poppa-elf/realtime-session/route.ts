import { track } from '@vercel/analytics/server'
import { after, NextRequest, NextResponse } from 'next/server'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import { recordedFlightYear } from '@/lib/flight-data'
import {
  buildRealtimeSessionConfig,
  createToolToken,
  hangUpRealtimeCall,
  MAX_VOICE_SESSION_SECONDS,
  safetyIdentifier,
  SERVER_HANGUP_AFTER_SECONDS,
} from '@/lib/poppa-elf/realtime'

// Long enough for the server-side hang-up scheduled below
export const maxDuration = 300

/**
 * Starts a Poppa Elf Realtime voice call.
 *
 * The app sends its WebRTC SDP offer here. We forward it to OpenAI along with
 * the session config, using our own API key, and hand back the SDP answer plus
 * a short-lived token for running Poppa Elf's tools. No OpenAI key ever leaves
 * the server.
 *
 * The app hangs up at the session cap, but the server also hangs the call up
 * shortly after, so a client that never hangs up can't keep the call running.
 */
export async function POST(req: NextRequest) {
  const startedAt = Date.now()
  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json({ error: 'OpenAI API key not configured' }, { status: 500 })
  }

  let body: { sdp?: unknown; deviceId?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { sdp } = body
  if (typeof sdp !== 'string' || !sdp.startsWith('v=')) {
    return NextResponse.json({ error: 'An SDP offer is required' }, { status: 400 })
  }
  const deviceId = typeof body.deviceId === 'string' && body.deviceId.length <= 128 ? body.deviceId : null

  // A handful of sessions per window, per network and per device
  const ip = clientIp(req)
  const limits = [rateLimit(`voice-ip:${ip}`, 10, 10 * 60 * 1000)]
  if (deviceId) limits.push(rateLimit(`voice-device:${deviceId}`, 30, 24 * 60 * 60 * 1000))
  const blocked = limits.find((limit) => !limit.ok)
  if (blocked) {
    return NextResponse.json(
      { error: 'Poppa Elf needs a little cocoa break. Try again soon!' },
      { status: 429, headers: { 'Retry-After': String(blocked.retryAfterSeconds) } }
    )
  }

  // Fix the flight year once so the prompt and the tool token agree for the whole call
  const flightYear = recordedFlightYear()
  const form = new FormData()
  form.set('sdp', sdp)
  form.set('session', JSON.stringify(buildRealtimeSessionConfig(flightYear)))

  const headers: Record<string, string> = { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }
  if (deviceId) headers['OpenAI-Safety-Identifier'] = safetyIdentifier(deviceId)

  const response = await fetch('https://api.openai.com/v1/realtime/calls', {
    method: 'POST',
    headers,
    body: form,
  })

  if (!response.ok) {
    const errorText = await response.text().catch(() => '')
    console.error('[Poppa Elf Voice] Failed to start Realtime call:', response.status, errorText)
    return NextResponse.json({ error: 'Unable to start Poppa Elf voice' }, { status: 502 })
  }

  const answerSdp = await response.text()
  const { token, sessionId } = createToolToken(flightYear)

  // OpenAI returns the call's URL in Location, e.g. /v1/realtime/calls/{call_id}
  const callId = response.headers.get('location')?.split('/').filter(Boolean).pop() ?? null
  console.log('[Poppa Elf Voice] Call started', {
    callId,
    sessionId,
    device: deviceId ? safetyIdentifier(deviceId) : null,
    capSeconds: MAX_VOICE_SESSION_SECONDS,
  })

  if (callId) {
    after(async () => {
      const waitMs = startedAt + SERVER_HANGUP_AFTER_SECONDS * 1000 - Date.now()
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, waitMs)))
      try {
        // Usually the app has already hung up and OpenAI reports the call as gone
        const status = await hangUpRealtimeCall(callId)
        console.log('[Poppa Elf Voice] Server hang-up', { callId, status })
      } catch (error) {
        console.error('[Poppa Elf Voice] Server hang-up failed', { callId, error })
      }
    })
  } else {
    console.warn('[Poppa Elf Voice] No call id in Location header; the session cap is only enforced by the app')
  }

  await track('poppa_elf_voice_session_started', {})

  return NextResponse.json(
    {
      sdp: answerSdp,
      sessionId,
      toolToken: token,
      maxSessionSeconds: MAX_VOICE_SESSION_SECONDS,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
