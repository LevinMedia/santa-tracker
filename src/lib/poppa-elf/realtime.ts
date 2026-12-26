import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto'
import { RunContext } from '@openai/agents'
import { getPoppaElfTools } from '@/lib/poppa-elf-tools'
import { recordedFlightYear } from '@/lib/flight-data'
import { poppaElfInstructions, POPPA_ELF_VOICE_INSTRUCTIONS } from '@/lib/poppa-elf/instructions'

/** Longest a single voice session may run before the app signs off and hangs up */
export const MAX_VOICE_SESSION_SECONDS = 270

/**
 * When the server hangs the call up itself, measured from the session request.
 * A backstop for clients that never hang up. It has to fit inside the session
 * route's `maxDuration` (300 s), so the session cap above is kept under it.
 */
export const SERVER_HANGUP_AFTER_SECONDS = MAX_VOICE_SESSION_SECONDS + 15

/** Ends a Realtime call from the server */
export async function hangUpRealtimeCall(callId: string): Promise<number> {
  const response = await fetch(`https://api.openai.com/v1/realtime/calls/${encodeURIComponent(callId)}/hangup`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
  })
  return response.status
}

const REALTIME_MODEL = process.env.POPPA_ELF_REALTIME_MODEL || 'gpt-realtime-2.1'
const REALTIME_VOICE = process.env.POPPA_ELF_REALTIME_VOICE || 'ballad'

type FunctionToolLike = {
  type: string
  name: string
  description: string
  parameters: unknown
  invoke: (runContext: RunContext, input: string) => Promise<unknown>
}

// Poppa Elf's tools for a flight year, by name
function toolsByName(year: number): Map<string, FunctionToolLike> {
  return new Map((getPoppaElfTools(year) as unknown as FunctionToolLike[]).map((tool) => [tool.name, tool]))
}

/**
 * Session config for a Poppa Elf Realtime voice call. It's built on the server
 * so the app can't change the prompt, voice, or tools. `year` is the flight the
 * session talks about; the same year goes into the session's tool token so the
 * tools keep reading that flight even if FLIGHT_END passes mid-call.
 */
export function buildRealtimeSessionConfig(year: number = recordedFlightYear()) {
  return {
    type: 'realtime',
    model: REALTIME_MODEL,
    instructions: `${poppaElfInstructions(year)}\n\n${POPPA_ELF_VOICE_INSTRUCTIONS}`,
    output_modalities: ['audio'],
    max_output_tokens: 1024,
    audio: {
      input: {
        transcription: { model: 'gpt-4o-mini-transcribe' },
        noise_reduction: { type: 'near_field' },
        // Low eagerness gives kids time to pause mid-thought without being cut off
        turn_detection: { type: 'semantic_vad', eagerness: 'low', create_response: true, interrupt_response: true },
      },
      output: { voice: REALTIME_VOICE },
    },
    tools: [...toolsByName(year).values()].map((tool) => ({
      type: 'function',
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    })),
    tool_choice: 'auto',
  }
}

/**
 * Runs one of Poppa Elf's tools by name with the JSON arguments the model
 * produced, against the flight year the voice session was started with
 */
export async function runPoppaElfTool(name: string, argumentsJson: string, year: number): Promise<string> {
  const tool = toolsByName(year).get(name)
  if (!tool) {
    throw new UnknownToolError(name)
  }
  const result = await tool.invoke(new RunContext(), argumentsJson)
  return typeof result === 'string' ? result : JSON.stringify(result)
}

export class UnknownToolError extends Error {
  constructor(name: string) {
    super(`Unknown tool: ${name}`)
  }
}

// Tool tokens let the app run Poppa Elf's tools for one voice session only.
// They're signed rather than stored, so no database is needed.

function tokenSecret(): string {
  const secret = process.env.POPPA_ELF_SESSION_SECRET || process.env.OPENAI_API_KEY
  if (!secret) throw new Error('No secret available to sign Poppa Elf tool tokens')
  return createHash('sha256').update(`poppa-elf-tool-token:${secret}`).digest('hex')
}

function sign(payload: string): string {
  return createHmac('sha256', tokenSecret()).update(payload).digest('base64url')
}

/** `year` is the flight year the session's prompt and tool descriptions were built for */
export function createToolToken(year: number): { token: string; sessionId: string; expiresAt: number } {
  const sessionId = randomUUID()
  // A little slack past the session cap so a last tool call can still finish
  const expiresAt = Date.now() + (MAX_VOICE_SESSION_SECONDS + 60) * 1000
  const payload = Buffer.from(JSON.stringify({ sid: sessionId, exp: expiresAt, yr: year })).toString('base64url')
  return { token: `${payload}.${sign(payload)}`, sessionId, expiresAt }
}

export function verifyToolToken(token: string | null | undefined): { sessionId: string; year: number } | null {
  if (!token) return null
  const [payload, signature] = token.split('.')
  if (!payload || !signature) return null

  const expected = Buffer.from(sign(payload))
  const actual = Buffer.from(signature)
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null

  try {
    const { sid, exp, yr } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'))
    if (typeof sid !== 'string' || typeof exp !== 'number' || exp < Date.now()) return null
    // Tokens signed before the year was added: fall back to the current rule
    const year = Number.isInteger(yr) ? (yr as number) : recordedFlightYear()
    return { sessionId: sid, year }
  } catch {
    return null
  }
}

/** Hashes the device id so OpenAI gets a stable safety identifier without the raw value */
export function safetyIdentifier(deviceId: string): string {
  return createHash('sha256').update(`poppa-elf:${deviceId}`).digest('hex').slice(0, 32)
}
