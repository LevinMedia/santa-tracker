import { notFound } from 'next/navigation'
import VoiceTestClient from './VoiceTestClient'

// Developer page for trying Poppa Elf Realtime voice in a desktop browser.
// Hidden in production unless ENABLE_VOICE_TEST is set.
export default function VoiceTestPage() {
  if (process.env.NODE_ENV === 'production' && !process.env.ENABLE_VOICE_TEST) {
    notFound()
  }
  return <VoiceTestClient />
}
