'use client'

import { useEffect, useState } from 'react'
import PoppaElfAvatar from '@/components/PoppaElfAvatar'
import {
  REOPEN_POPPA_ELF_KEY,
  isInAppBrowser,
  type VoiceFailure,
  type VoiceStatus,
} from '@/lib/poppa-elf/voice-session'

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
  const micState = useMicPermission()
  const [inApp] = useState(isInAppBrowser)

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
  const micState = useMicPermission()
  const micFixed = reason === 'mic-denied' && micState === 'granted'

  return (
    <div className="self-stretch border border-[#ff6b6b]/50 p-3 text-sm text-[#ff8a8a] space-y-2">
      {!micFixed && <p>{message}</p>}
      {reason === 'mic-denied' && (
        <div className="text-xs text-[#66ff66]/80">{micFixed ? <MicReady /> : <MicHelp />}</div>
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

type MicFix = {
  steps: string
  /** One tap that gets them most of the way: reopen the prompt, or copy the browser's settings page for this site */
  action: 'reload' | 'copy-settings' | null
  settingsUrl?: string
}

/** How to turn the mic back on after saying no, for the browser they're in */
function micFix(): MicFix {
  const ua = navigator.userAgent
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const site = encodeURIComponent(window.location.origin)
  // Safari and every iOS browser forget a "Don't Allow" when the page reloads, so reloading asks again
  if (isIOS && /CriOS|FxiOS|EdgiOS/i.test(ua)) {
    return {
      steps: "If it still doesn't ask, open the Settings app, find this browser, and turn on Microphone.",
      action: 'reload',
    }
  }
  if (isIOS) {
    return {
      steps: 'If it still doesn\'t ask, tap "aA" in the address bar, choose Website Settings, and set Microphone to Allow.',
      action: 'reload',
    }
  }
  if (/Android/i.test(ua)) {
    return {
      steps: 'Tap the icon to the left of the web address, choose Permissions, and turn on Microphone. Then try again.',
      action: null,
    }
  }
  // Desktop Chrome-family browsers remember the block, but have a settings page just for this site
  if (/Edg\//.test(ua)) {
    return {
      steps: 'Paste it into the address bar, set Microphone to Allow, then come back here.',
      action: 'copy-settings',
      settingsUrl: `edge://settings/content/siteDetails?site=${site}`,
    }
  }
  if (/Chrome|Chromium/i.test(ua)) {
    return {
      steps: 'Paste it into the address bar, set Microphone to Allow, then come back here.',
      action: 'copy-settings',
      settingsUrl: `chrome://settings/content/siteDetails?site=${site}`,
    }
  }
  if (/Safari/i.test(ua)) {
    return {
      steps: "If it still doesn't ask, open Safari > Settings for This Website and set Microphone to Allow.",
      action: 'reload',
    }
  }
  if (/Firefox/i.test(ua)) {
    return {
      steps: "If it still doesn't ask, click the microphone icon next to the web address and remove the block.",
      action: 'reload',
    }
  }
  return { steps: 'Click the icon next to the web address, allow the microphone, then try again.', action: null }
}

/** The mic permission, kept current if they change it in settings while the page is open */
function useMicPermission(): PermissionState | null {
  const [state, setState] = useState<PermissionState | null>(null)

  useEffect(() => {
    let status: PermissionStatus | undefined
    let cancelled = false
    const update = () => status && setState(status.state)
    // Some browsers (older Safari, Firefox) can't report the mic; we just show the general help then
    navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((result) => {
        if (cancelled) return
        status = result
        setState(result.state)
        status.addEventListener('change', update)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      status?.removeEventListener('change', update)
    }
  }, [])

  return state
}

const FIX_BUTTON =
  'border border-[#33ff33]/60 px-3 py-1 text-[#33ff33] hover:bg-[#33ff33] hover:text-black cursor-pointer'

// These only render in the open drawer, never on the server, so reading navigator here is safe
function MicHelp() {
  const [fix] = useState(micFix)
  const [copied, setCopied] = useState(false)

  const reload = () => {
    // Bring them straight back to Poppa Elf after the reload
    try {
      sessionStorage.setItem(REOPEN_POPPA_ELF_KEY, 'true')
    } catch {
      // Storage blocked; they'll just reopen him from the menu
    }
    window.location.reload()
  }

  const copySettings = async () => {
    if (!fix.settingsUrl) return
    try {
      await navigator.clipboard.writeText(fix.settingsUrl)
      setCopied(true)
    } catch {
      // Clipboard blocked; the link is shown below so they can copy it by hand
      setCopied(false)
    }
  }

  return (
    <div className="space-y-2">
      <p>To talk with Poppa Elf, the microphone needs to be on.</p>
      {fix.action === 'reload' && (
        <>
          <button type="button" onClick={reload} className={FIX_BUTTON}>
            ASK FOR THE MICROPHONE AGAIN
          </button>
          <p>The page will reload and Poppa Elf will call back. Tap Accept Call, then tap Allow when your browser asks. {fix.steps}</p>
        </>
      )}
      {fix.action === 'copy-settings' && (
        <>
          <button type="button" onClick={copySettings} className={FIX_BUTTON}>
            {copied ? 'COPIED! NOW PASTE IT' : 'COPY MICROPHONE SETTINGS LINK'}
          </button>
          <p>
            {fix.steps}{' '}
            <span className="block mt-1 break-all select-all opacity-70">{fix.settingsUrl}</span>
          </p>
          <p className="opacity-80">
            Or click the icon to the left of the web address and turn on Microphone.
          </p>
        </>
      )}
      {fix.action === null && <p>{fix.steps}</p>}
    </div>
  )
}

/** Shown once the mic is switched back on in settings, so they know it worked */
function MicReady() {
  return <p className="text-[#33ff33]">Microphone is on! Poppa Elf can hear you now.</p>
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
