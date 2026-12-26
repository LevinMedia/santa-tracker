import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/lib/rate-limit'
import { runPoppaElfTool, UnknownToolError, verifyToolToken } from '@/lib/poppa-elf/realtime'

/**
 * Runs one of Poppa Elf's flight-data tools for a Realtime voice session.
 *
 * During a voice call the model asks the app to call a tool, the app forwards
 * the call here, and sends the result back to the model. The flight data stays
 * on the server.
 */
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  const session = verifyToolToken(authHeader?.replace(/^Bearer\s+/i, ''))
  if (!session) {
    return NextResponse.json({ error: 'Invalid or expired voice session' }, { status: 401 })
  }

  const limit = rateLimit(`voice-tool:${session.sessionId}`, 60, 60 * 1000)
  if (!limit.ok) {
    return NextResponse.json({ error: 'Too many tool calls' }, { status: 429 })
  }

  let body: { name?: unknown; arguments?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { name } = body
  const args = typeof body.arguments === 'string' ? body.arguments : JSON.stringify(body.arguments ?? {})
  if (typeof name !== 'string') {
    return NextResponse.json({ error: 'Tool name is required' }, { status: 400 })
  }

  try {
    console.log('[Poppa Elf Voice] Tool call:', name)
    const output = await runPoppaElfTool(name, args, session.year)
    return NextResponse.json({ output })
  } catch (error) {
    if (error instanceof UnknownToolError) {
      return NextResponse.json({ error: error.message }, { status: 404 })
    }
    console.error('[Poppa Elf Voice] Tool failed:', name, error)
    // Give the model something it can talk around instead of failing the turn
    return NextResponse.json({ output: 'The flight records are a bit frosty right now. Try asking another way.' })
  }
}
