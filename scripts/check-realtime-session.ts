/**
 * Checks that OpenAI accepts Poppa Elf's Realtime session config (model, voice,
 * tool schemas) by minting a throwaway client secret. No audio, no call.
 *
 * Run: npx tsx scripts/check-realtime-session.ts
 */
import { config } from 'dotenv'
config({ path: '.env.local' })

import { buildRealtimeSessionConfig } from '../src/lib/poppa-elf/realtime'

async function main() {
  const session = buildRealtimeSessionConfig()
  const response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expires_after: { anchor: 'created_at', seconds: 10 }, session }),
  })
  const body = await response.json()
  if (!response.ok) {
    console.error('❌ OpenAI rejected the session config:', response.status, JSON.stringify(body, null, 2))
    process.exit(1)
  }
  const accepted = body.session ?? {}
  console.log('✅ Session config accepted')
  console.log('   model:', accepted.model)
  console.log('   voice:', accepted.audio?.output?.voice)
  console.log('   tools:', (accepted.tools ?? []).map((t: { name: string }) => t.name).join(', '))
}

main()
