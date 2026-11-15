import { track } from '@vercel/analytics/server'
import { NextRequest, NextResponse } from 'next/server'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import {
  buildRealtimeSessionConfig,
  createToolToken,
  MAX_VOICE_SESSION_SECONDS,
  safetyIdentifier,
} from '@/lib/poppa-elf/realtime'

/**
 * Starts a Poppa Elf Realtime voice call.
 *
 * The app sends its WebRTC SDP offer here. We forward it to OpenAI along with
 * the session config, using our own API key, and hand back the SDP answer plus
 * a short-lived token for running Poppa Elf's tools. No OpenAI key ever leaves
 * the server.
 */
export async function POST(req: NextRequest) {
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

  const form = new FormData()
  form.set('sdp', sdp)
  form.set('session', JSON.stringify(buildRealtimeSessionConfig()))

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
  const { token, sessionId } = createToolToken()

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
