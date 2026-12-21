'use client'

import { useEffect, useState } from 'react'
import PoppaElfAvatar from '@/components/PoppaElfAvatar'
import { isInAppBrowser, microphonePermission, type VoiceFailure, type VoiceStatus } from '@/lib/poppa-elf/voice-session'

// Poppa Elf's voice call UI, following the iOS app and PR #107's design:
// an incoming-call screen, then a call stage where his pixel portrait talks.

const STATUS_LABELS: Record<VoiceStatus, string> = {
  connecting: 'CALLING THE NORTH POLE...',
  listening: 'LISTENING... JUST TALK!',
  hearing: "I'M LISTENING...",
  thinking: 'HMM, LET ME THINK...',
  talking: 'POPPA ELF IS TALKING',
  ended: 'CALL ENDED',
}

function PhoneIcon({ down = false }: { down?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="currentColor"
      aria-hidden="true"
      className={down ? 'rotate-[135deg]' : ''}
    >
      <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.6a1 1 0 0 1-.25 1l-2.2 2.2z" />
    </svg>
  )
}

export function IncomingCall({
  canCall,
  onAccept,
  onChat,
}: {
  canCall: boolean
  onAccept: () => void
  onChat: () => void
}) {
  const [micState, setMicState] = useState<PermissionState | null>(null)
  const [inApp] = useState(isInAppBrowser)

  useEffect(() => {
    microphonePermission().then(setMicState)
  }, [])

  return (
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-4 px-6 py-8">
      <div className="text-[11px] tracking-[0.15em] text-[#33ff33]/80">INCOMING CALL FROM:</div>
      <PoppaElfAvatar className="w-[200px] h-auto animate-poppa-ring" />
      <div className="w-full max-w-[320px] flex flex-col gap-3 pt-2">
        {canCall && !inApp && (
          <button
            type="button"
            onClick={onAccept}
            className="flex items-center justify-center gap-2 bg-[#33ff33] text-black border border-[#33ff33] hover:bg-black hover:text-[#33ff33] transition-colors text-sm tracking-wider px-4 py-3 cursor-pointer"
          >
            <PhoneIcon /> ACCEPT CALL
          </button>
        )}
        <button
          type="button"
          onClick={onChat}
          className="bg-black text-[#33ff33] border border-[#33ff33] hover:bg-[#33ff33] hover:text-black transition-colors text-sm tracking-wider px-4 py-3 cursor-pointer"
        >
          CHAT WITH POPPA ELF
        </button>
      </div>
      <div className="w-full max-w-[320px] text-[11px] leading-relaxed text-[#66ff66]/70 text-center">
        {inApp ? (
          <InAppBrowserHelp />
        ) : !canCall ? (
          <p>This browser can&apos;t make calls to the North Pole, but you can still chat by typing.</p>
        ) : micState === 'denied' ? (
          <MicHelp />
        ) : (
          <>
            {micState !== 'granted' && (
              <p className="mb-2">Your browser will ask to use your microphone. Tap Allow so Poppa Elf can hear you.</p>
            )}
            <p className="opacity-80">
              Your voice goes to OpenAI to translate your language into &ldquo;Elf&rdquo; and back again. The creator of
              this site never hears it or stores it.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

export function CallStage({
  status,
  secondsLeft,
  getLevel,
  onHangUp,
}: {
  status: VoiceStatus
  secondsLeft: number | null
  /** How loud Poppa Elf is right now, so his mouth moves with his voice */
  getLevel: () => number | null
  onHangUp: () => void
}) {
  return (
    <>
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col items-center justify-center gap-5 px-6 py-8">
        <PoppaElfAvatar talking={status === 'talking'} getLevel={getLevel} className="w-[260px] max-w-[70vw] h-auto" />
        <div className="text-xs tracking-[0.15em] text-[#33ff33] animate-poppa-status" aria-live="polite">
          {STATUS_LABELS[status]}
        </div>
      </div>
      <div className="flex-shrink-0 flex items-center justify-center gap-4 py-4 border-t border-[#33ff33]/30">
        {secondsLeft !== null && (
          <span className="text-[11px] text-[#33ff33]/60">
            {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')} left
          </span>
        )}
        <button
          type="button"
          onClick={onHangUp}
          className="flex items-center gap-2 bg-[#ff4d4d] text-black border border-[#ff4d4d] hover:bg-black hover:text-[#ff4d4d] transition-colors text-xs tracking-wider px-4 py-2 cursor-pointer"
        >
          <PhoneIcon down /> HANG UP
        </button>
      </div>
    </>
  )
}

/** Why the last call failed, with a way to fix it and try again */
export function CallError({
  reason,
  message,
  onRetry,
}: {
  reason: VoiceFailure
  message: string
  onRetry: () => void
}) {
  return (
    <div className="self-stretch border border-[#ff6b6b]/50 p-3 text-sm text-[#ff8a8a] space-y-2">
      <p>{message}</p>
      {reason === 'mic-denied' && (
        <div className="text-xs text-[#66ff66]/80">
          <MicHelp />
        </div>
      )}
      {reason !== 'unsupported' && (
        <button
          type="button"
          onClick={onRetry}
          className="flex items-center gap-2 bg-black text-[#33ff33] border border-[#33ff33] hover:bg-[#33ff33] hover:text-black transition-colors text-xs px-3 py-1.5 cursor-pointer"
        >
          <PhoneIcon /> TRY CALLING AGAIN
        </button>
      )}
    </div>
  )
}

/** How to turn the mic back on after saying no, for the browser they're in */
function micSteps(): string {
  const ua = navigator.userAgent
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (isIOS && /CriOS|FxiOS|EdgiOS/i.test(ua)) {
    return 'Open the Settings app, find this browser, and turn on Microphone. Then come back and try again.'
  }
  if (isIOS) {
    return 'Tap the "aA" button in the address bar, choose Website Settings, and set Microphone to Allow. Then try again.'
  }
  if (/Android/i.test(ua)) {
    return 'Tap the icon to the left of the web address, choose Permissions, and turn on Microphone. Then try again.'
  }
  if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua)) {
    return 'Open Safari > Settings for This Website and set Microphone to Allow. Then try again.'
  }
  return 'Click the icon next to the web address, allow the microphone, then try again.'
}

// These only render in the open drawer, never on the server, so reading navigator here is safe
function MicHelp() {
  return <p>To talk with Poppa Elf, the microphone needs to be on. {micSteps()}</p>
}

/** Apps like Instagram open links in their own browser, which usually can't use the mic */
function InAppBrowserHelp() {
  const [copied, setCopied] = useState(false)

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
    } catch {
      // Clipboard blocked; the instructions still help
    }
  }

  return (
    <div className="space-y-2">
      <p>
        To call Poppa Elf, open this page in Safari or Chrome. Apps like this one don&apos;t let websites use the
        microphone. Look for &quot;Open in browser&quot; in the menu.
      </p>
      <button
        type="button"
        onClick={copyLink}
        className="border border-[#33ff33]/60 px-3 py-1 text-[#33ff33] hover:bg-[#33ff33] hover:text-black cursor-pointer"
      >
        {copied ? 'LINK COPIED!' : 'COPY LINK'}
      </button>
    </div>
  )
}
