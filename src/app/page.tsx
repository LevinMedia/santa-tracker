'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState, useRef, useCallback, Suspense } from 'react'
import { trackCommandClick } from '@/lib/analytics'
import { LIVE_FLIGHT_FILE, FLIGHT_START, FLIGHT_END } from '@/lib/flight-window'
import {
  ANNOUNCEMENT_TEXT,
  ANNOUNCEMENT_TEXT_COMPLETE,
  ANNOUNCEMENT_TEXT_LIVE,
  ASCII_TITLE,
  BOOT_SEQUENCE,
  COMMAND_OPTIONS,
  MENU_ITEMS,
  currentFlightYear,
  previousFlightYear,
} from '@/lib/app-content'
import Snowfall from '@/components/Snowfall'
import PoppaElfChat from '@/components/PoppaElfChat'
import { REOPEN_POPPA_ELF_KEY } from '@/lib/poppa-elf/voice-session'
import { unlockSounds } from '@/lib/poppa-elf/sounds'
import AboutDrawer from '@/components/AboutDrawer'

type Phase = 'before' | 'live' | 'complete'

type LineKind = 'text' | 'hr' | 'ascii' | 'countdown' | 'menu'

interface TerminalLine {
  id: string
  kind: LineKind
  text?: string
  /** Extra space below, after a command's last line */
  spaced?: boolean
}

/** Set once the full intro has played; later visits open straight to the menu */
const HAS_BOOTED_KEY = 'hasBooted'
/** The old persisted scrollback, replaced by HAS_BOOTED_KEY */
const LEGACY_HISTORY_KEY = 'terminalHistory'

const LONG_PRESS_MS = 600

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** The single replay shown in the menu: this year's once the flight is over, otherwise last year's */
function replayKeyFor(phase: Phase) {
  return phase === 'complete' ? '5' : 'R'
}

function menuOptionsFor(phase: Phase) {
  const replayKey = replayKeyFor(phase)
  return COMMAND_OPTIONS.filter(option => (option.key === '5' || option.key === 'R' ? option.key === replayKey : true))
}

function announcementFor(phase: Phase) {
  if (phase === 'live') return ANNOUNCEMENT_TEXT_LIVE
  if (phase === 'complete') return ANNOUNCEMENT_TEXT_COMPLETE
  return ANNOUNCEMENT_TEXT
}

const BUTTON_BASE =
  'flex w-full items-center justify-start text-left px-3 py-2 tracking-[0.15em] uppercase transition-colors duration-150 whitespace-nowrap'

/** Announcement, call to action, and the command buttons */
function MenuEntry({
  phase,
  isActive,
  animate,
  onCommand,
  onGrow,
  onReady,
}: {
  phase: Phase
  isActive: boolean
  /** Only the first menu after a full intro types out; later ones appear at once */
  animate: boolean
  onCommand: (key: string) => void
  onGrow: () => void
  onReady: () => void
}) {
  const announcement = announcementFor(phase)
  const options = menuOptionsFor(phase)
  const isLive = phase === 'live'

  const [typedCount, setTypedCount] = useState(animate ? 0 : announcement.length)
  const [visibleButtons, setVisibleButtons] = useState(animate ? 0 : options.length)
  const typingDone = typedCount >= announcement.length
  const shownButtons = Math.min(visibleButtons, options.length)

  // Type the announcement
  useEffect(() => {
    if (typingDone) return
    const timer = setTimeout(() => {
      setTypedCount(count => count + 1)
      onGrow()
    }, 15)
    return () => clearTimeout(timer)
  }, [typedCount, typingDone, onGrow])

  // Then stream in the buttons one by one
  useEffect(() => {
    if (!typingDone || visibleButtons >= options.length) return
    const timer = setTimeout(() => {
      setVisibleButtons(count => count + 1)
      onGrow()
    }, visibleButtons === 0 ? 270 : 120)
    return () => clearTimeout(timer)
  }, [typingDone, visibleButtons, options.length, onGrow])

  const allShown = typingDone && shownButtons >= options.length
  useEffect(() => {
    if (allShown && isActive) onReady()
  }, [allShown, isActive, onReady])

  return (
    <div className="mt-2 mb-10 animate-fadeIn">
      <p className="mb-4" onClick={() => setTypedCount(announcement.length)}>
        {announcement.slice(0, typedCount)}
      </p>
      {typingDone && (
        <>
          <div>Click, tap or enter command to continue:</div>
          <div className="mt-3 inline-flex flex-col gap-2">
            {isLive && (
              <div className="min-h-[1.5em]">
                <button
                  type="button"
                  onClick={() => {
                    trackCommandClick('L', 'LIVE NOW - TRACK SANTA')
                    onCommand('L')
                  }}
                  className={`${BUTTON_BASE} ${
                    !isActive
                      ? 'bg-red-900/50 text-red-300 border border-dashed border-red-500/50 opacity-50 cursor-not-allowed'
                      : 'bg-red-600 text-white border border-red-500 hover:bg-red-500 shadow-[0_0_20px_rgba(239,68,68,0.5)] cursor-pointer animate-pulse'
                  }`}
                  disabled={!isActive}
                >
                  <span className="font-bold underline">L</span>
                  <span className="ml-3 leading-none flex items-center gap-2">
                    <span className="w-2 h-2 bg-white rounded-full animate-ping" />
                    LIVE NOW - TRACK SANTA
                  </span>
                </button>
              </div>
            )}
            {options.slice(0, shownButtons).map(option => {
              // Poppa Elf is the headline option, in solid bright green
              const isHighlighted = option.key === 'P' && isActive
              return (
                <div key={option.key} className="min-h-[1.5em]">
                  <button
                    type="button"
                    onClick={() => {
                      trackCommandClick(option.key, option.label)
                      onCommand(option.key)
                    }}
                    className={`${BUTTON_BASE} ${
                      !isActive
                        ? 'bg-black text-[#33ff33] border border-dashed border-[#33ff33]/50 opacity-50 cursor-not-allowed'
                        : isHighlighted
                          ? 'bg-[#33ff33] text-black border border-[#33ff33] hover:bg-[#29d829] hover:border-[#29d829] shadow-[0_0_20px_rgba(51,255,51,0.5)] cursor-pointer'
                          : 'bg-black text-[#33ff33] border border-[#33ff33] hover:bg-[#33ff33] hover:text-black shadow-[0_0_12px_rgba(51,255,51,0.25)] cursor-pointer'
                    }`}
                    disabled={!isActive}
                  >
                    <span className="font-bold underline">{option.key}</span>
                    <span className="ml-3 leading-none">{option.label}</span>
                  </button>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

function HomeContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const forceLive = searchParams.get('forceLive') === 'true'

  const [lines, setLines] = useState<TerminalLine[]>([])
  /** The command being typed at the prompt during the intro */
  const [typingText, setTypingText] = useState<string | null>(null)
  /** The menu that accepts input; older menus are dimmed */
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null)
  const [animatedMenuId, setAnimatedMenuId] = useState<string | null>(null)
  const [menuReady, setMenuReady] = useState(false)
  const [isBooting, setIsBooting] = useState(false)
  const [userInput, setUserInput] = useState('')
  const [cursorVisible, setCursorVisible] = useState(true)
  const [countdown, setCountdown] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 })
  const [phase, setPhase] = useState<Phase>('before')
  const [isAboutOpen, setIsAboutOpen] = useState(false)
  const [isPoppaElfOpen, setIsPoppaElfOpen] = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const lineCounter = useRef(0)
  /** Bumped to cancel a running intro */
  const bootGeneration = useRef(0)
  const isBusy = useRef(false)
  const longPressTimer = useRef<NodeJS.Timeout | null>(null)

  const isLive = phase === 'live'

  const nextId = useCallback((prefix: string) => `${prefix}-${++lineCounter.current}`, [])

  const scrollToBottom = useCallback(() => {
    const container = containerRef.current
    if (container) container.scrollTop = container.scrollHeight
  }, [])

  const append = useCallback(
    (kind: LineKind, text?: string, spaced = false) => {
      const id = nextId(kind)
      setLines(prev => [...prev, { id, kind, text, spaced }])
      return id
    },
    [nextId],
  )

  const replace = useCallback((id: string, text: string) => {
    setLines(prev => prev.map(line => (line.id === id ? { ...line, text } : line)))
  }, [])

  // Reopen Poppa Elf if the page reloaded so the browser would ask for the mic again
  useEffect(() => {
    const reopen = setTimeout(() => {
      try {
        // PoppaElfChat clears the flag once it has rung again
        if (sessionStorage.getItem(REOPEN_POPPA_ELF_KEY)) setIsPoppaElfOpen(true)
      } catch {
        // Storage blocked; nothing to reopen
      }
    }, 0)
    return () => clearTimeout(reopen)
  }, [])

  // Keep the newest output in view
  useEffect(() => {
    scrollToBottom()
  }, [lines, typingText, menuReady, scrollToBottom])

  const handleMenuReady = useCallback(() => setMenuReady(true), [])

  // MARK: Boot

  const showMenu = useCallback(
    (animate: boolean) => {
      const id = append('menu')
      setActiveMenuId(id)
      setAnimatedMenuId(animate ? id : null)
      setMenuReady(false)
      isBusy.current = false
    },
    [append],
  )

  /** Title, rule and a fresh menu: where every command ends up, and where repeat visits start */
  const resetToMenu = useCallback(() => {
    bootGeneration.current++
    setIsBooting(false)
    setTypingText(null)
    setUserInput('')
    setLines([
      { id: nextId('ascii'), kind: 'ascii' },
      { id: nextId('hr'), kind: 'hr' },
    ])
    showMenu(false)
  }, [nextId, showMenu])

  const runBootSequence = useCallback(async () => {
    const generation = ++bootGeneration.current
    const alive = () => bootGeneration.current === generation
    const started = Date.now()
    const waitUntil = async (ms: number) => {
      const remaining = started + ms - Date.now()
      if (remaining > 0) await sleep(remaining)
    }

    isBusy.current = true
    setIsBooting(true)
    setLines([])
    setActiveMenuId(null)
    setAnimatedMenuId(null)
    setMenuReady(false)
    setUserInput('')

    for (const line of BOOT_SEQUENCE) {
      await waitUntil(line.delay)
      if (!alive()) return
      if (line.isCommand) {
        for (let count = 0; count <= line.text.length; count++) {
          setTypingText(line.text.slice(0, count))
          await sleep(50)
          if (!alive()) return
        }
        await sleep(200)
        if (!alive()) return
        setTypingText(null)
      }
      append('text', line.text)
    }

    await waitUntil(2000)
    if (!alive()) return
    append('ascii')

    for (const item of MENU_ITEMS) {
      await waitUntil(item.delay)
      if (!alive()) return
      if (item.type === 'hr' || item.type === 'countdown') {
        append(item.type)
      } else if (item.isSecurityBypass) {
        const frames = ['/', '—', '\\', '|']
        const id = append('text', `${item.text} / ...`)
        for (let frame = 1; frame <= 25; frame++) {
          await sleep(120)
          if (!alive()) return
          replace(id, `${item.text} ${frames[frame % 4]} ${'.'.repeat((frame % 3) + 1)}`)
        }
      } else {
        append('text', item.text)
      }
    }

    await waitUntil(8400)
    if (!alive()) return
    localStorage.setItem(HAS_BOOTED_KEY, 'true')
    setIsBooting(false)
    showMenu(true)
  }, [append, replace, showMenu])

  /** Skips whatever part of the intro is still playing */
  const skipIntro = useCallback(() => {
    if (!isBooting) return
    localStorage.setItem(HAS_BOOTED_KEY, 'true')
    resetToMenu()
  }, [isBooting, resetToMenu])

  /** Plays the full intro again (long-press or double-click the title) */
  const replayIntro = useCallback(() => {
    if (isBusy.current || isAboutOpen || isPoppaElfOpen) return
    runBootSequence()
  }, [isAboutOpen, isPoppaElfOpen, runBootSequence])

  useEffect(() => {
    const boot = bootGeneration
    const start = setTimeout(() => {
      const hasBooted = localStorage.getItem(HAS_BOOTED_KEY) === 'true' || localStorage.getItem(LEGACY_HISTORY_KEY) !== null
      localStorage.removeItem(LEGACY_HISTORY_KEY)
      if (hasBooted) {
        localStorage.setItem(HAS_BOOTED_KEY, 'true')
        resetToMenu()
      } else {
        runBootSequence()
      }
    }, 0)
    // Stop a running intro when leaving the page
    return () => {
      clearTimeout(start)
      boot.current++
    }
  }, [resetToMenu, runBootSequence])

  // MARK: Clock

  useEffect(() => {
    const interval = setInterval(() => setCursorVisible(v => !v), 530)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    // Before the flight: to liftoff, holding at zero until the phase check swaps in "IT'S SANTA
    // TIME". Once the flight is complete: to next Christmas (local midnight), since next year's
    // flight window isn't known yet.
    const updateCountdown = () => {
      const now = new Date()
      let target = FLIGHT_START
      if (phase === 'complete') {
        const christmas = new Date(now.getFullYear(), 11, 25)
        if (now > christmas) christmas.setFullYear(now.getFullYear() + 1)
        target = christmas.getTime()
      }
      const diff = Math.max(0, target - now.getTime())
      setCountdown({
        days: Math.floor(diff / 86_400_000),
        hours: Math.floor((diff % 86_400_000) / 3_600_000),
        minutes: Math.floor((diff % 3_600_000) / 60_000),
        seconds: Math.floor((diff % 60_000) / 1000),
      })
    }
    updateCountdown()
    const interval = setInterval(updateCountdown, 1000)
    return () => clearInterval(interval)
  }, [phase])

  // Whether a phase change may rebuild the menu: it's on screen and nothing else is going on
  const menuIsIdle = useRef(false)
  useEffect(() => {
    menuIsIdle.current = activeMenuId !== null && !isBooting && !isAboutOpen && !isPoppaElfOpen
  }, [activeMenuId, isBooting, isAboutOpen, isPoppaElfOpen])

  // Before, during or after the flight, re-checked every 10 seconds. When it changes,
  // an idle menu is rebuilt so the live button and announcement update.
  const lastPhase = useRef<Phase | null>(null)
  useEffect(() => {
    const checkPhase = () => {
      const now = Date.now()
      const next: Phase = forceLive ? 'live' : now > FLIGHT_END ? 'complete' : now >= FLIGHT_START ? 'live' : 'before'
      if (next === lastPhase.current) return
      const isChange = lastPhase.current !== null
      lastPhase.current = next
      setPhase(next)
      if (isChange && menuIsIdle.current && !isBusy.current) resetToMenu()
    }
    const first = setTimeout(checkPhase, 0)
    const interval = setInterval(checkPhase, 10_000)
    return () => {
      clearTimeout(first)
      clearInterval(interval)
    }
  }, [forceLive, resetToMenu])

  // MARK: Commands

  /** Echoes the command and takes the menu out of play */
  const beginCommand = useCallback(
    (label: string) => {
      isBusy.current = true
      setActiveMenuId(null)
      setUserInput('')
      append('text', `> ${label.toUpperCase()}`)
    },
    [append],
  )

  const launch = useCallback(
    async ({ label, loading, frames, frameMs, ready, href }: {
      label: string
      loading: string
      frames: number
      frameMs: number
      ready: string
      href: string
    }) => {
      beginCommand(label)
      await sleep(200)
      const spinner = ['/', '-', '\\', '|']
      const id = append('text', `${loading} / ...`)
      for (let frame = 0; frame < frames; frame++) {
        replace(id, `${loading} ${spinner[frame % 4]} ${'.'.repeat((frame % 3) + 1)}`)
        await sleep(frameMs)
      }
      append('text', ready, true)
      await sleep(300)
      router.push(href)
    },
    [append, beginCommand, replace, router],
  )

  const handleCommand = useCallback(
    async (raw: string) => {
      const key = raw.trim().toUpperCase()
      if (!key || isBusy.current || !activeMenuId) return
      const replayKey = replayKeyFor(phase)

      if (key === 'L' && isLive) {
        return launch({
          label: 'LIVE NOW - TRACK SANTA',
          loading: 'CONNECTING TO LIVE SANTA FEED',
          frames: 15,
          frameMs: 100,
          ready: 'LIVE FEED ESTABLISHED. LAUNCHING TRACKER...',
          href: `/map?flight=${LIVE_FLIGHT_FILE}&mode=live`,
        })
      }

      if ((key === 'R' || key === '5') && key === replayKey) {
        const year = key === '5' ? currentFlightYear : previousFlightYear
        return launch({
          label: `${year} TRACKER REPLAY`,
          loading: `LOADING ${year} TRACKER REPLAY`,
          frames: 18,
          frameMs: 140,
          ready: `REPLAY READY. LAUNCHING ${year} MISSION...`,
          href: `/map?flight=${year}_santa_tracker&mode=replay`,
        })
      }

      if (key === 'P') {
        // Still inside the tap, so mobile browsers allow Poppa Elf's ring and startup sounds
        unlockSounds()
        setUserInput('')
        setIsPoppaElfOpen(true)
        return
      }

      if (key === 'A') {
        setUserInput('')
        setIsAboutOpen(true)
        return
      }

      if (key === 'S') {
        beginCommand('SHARE SANTA TRACKER')
        const shareLink = `${window.location.origin}/`
        let result = 'FAILED TO SHARE LINK. PLEASE TRY AGAIN.'
        try {
          if (typeof navigator.share === 'function') {
            await navigator.share({ title: 'Santa Tracker', text: 'Check out Santa Tracker!', url: shareLink })
            result = 'SHARE DIALOG OPENED. SEND SANTA TRACKER FROM YOUR DEVICE.'
          } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareLink)
            result = 'SANTA TRACKER LINK COPIED TO CLIPBOARD.'
          }
        } catch (error) {
          // Cancelling the share sheet lands here too
          if (error instanceof DOMException && error.name === 'AbortError') return resetToMenu()
          console.warn('Share failed', error)
        }
        append('text', result, true)
        await sleep(1500)
        resetToMenu()
        return
      }

      if (key === 'HELP') {
        beginCommand('HELP')
        await sleep(200)
        resetToMenu()
        return
      }

      beginCommand(key)
      await sleep(200)
      append('text', `UNKNOWN COMMAND "${key}"`)
      await sleep(1200)
      resetToMenu()
    },
    [activeMenuId, append, beginCommand, isLive, launch, phase, resetToMenu],
  )

  // Keyboard: any key skips the intro; otherwise type a command at the prompt
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (isPoppaElfOpen || isAboutOpen) return
      if (isBooting) {
        e.preventDefault()
        skipIntro()
        return
      }
      if (!activeMenuId || isBusy.current) return

      if (e.key === 'Enter') {
        e.preventDefault()
        handleCommand(userInput)
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        setUserInput(prev => prev.slice(0, -1))
      } else if (e.key.length === 1) {
        e.preventDefault()
        setUserInput(prev => prev + e.key.toUpperCase())
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeMenuId, handleCommand, isAboutOpen, isBooting, isPoppaElfOpen, skipIntro, userInput])

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current)
    longPressTimer.current = null
  }, [])

  const startLongPress = useCallback(() => {
    cancelLongPress()
    longPressTimer.current = setTimeout(() => {
      longPressTimer.current = null
      navigator.vibrate?.(15)
      replayIntro()
    }, LONG_PRESS_MS)
  }, [cancelLongPress, replayIntro])

  const closeAbout = useCallback(() => setIsAboutOpen(false), [])
  const closePoppaElf = useCallback(() => setIsPoppaElfOpen(false), [])

  const countdownText = () => {
    const pad = (n: number) => String(n).padStart(2, '0')
    const label = phase === 'complete' ? 'COUNTDOWN TO NEXT SANTA TIME' : 'COUNTDOWN TO SANTA TIME'
    return `    ${label} .. ${pad(countdown.days)}D ${pad(countdown.hours)}H ${pad(countdown.minutes)}M ${pad(countdown.seconds)}S`
  }

  return (
    <div className="w-full h-screen bg-black overflow-hidden relative">
      {/* CRT screen curvature effect */}
      <div
        className="absolute inset-0 pointer-events-none z-20"
        style={{
          background: 'radial-gradient(ellipse at center, transparent 0%, transparent 70%, rgba(0,0,0,0.4) 100%)',
          boxShadow: 'inset 0 0 100px rgba(0,0,0,0.5)',
        }}
      />

      {/* Scan lines */}
      <div
        className="absolute inset-0 pointer-events-none z-10 opacity-[0.08]"
        style={{
          backgroundImage: 'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0, 0, 0, 0.8) 2px, rgba(0, 0, 0, 0.8) 4px)',
        }}
      />

      {/* Green phosphor glow */}
      <div
        className="absolute inset-0 pointer-events-none z-10 opacity-30"
        style={{
          background: 'radial-gradient(ellipse at center, rgba(51, 255, 51, 0.1) 0%, transparent 70%)',
        }}
      />

      {/* Flicker effect */}
      <div className="absolute inset-0 pointer-events-none z-10 animate-flicker opacity-[0.02] bg-white" />

      {/* Fade the scrollback out under the top edge */}
      <div className="absolute inset-x-0 top-0 h-16 pointer-events-none z-[5] bg-gradient-to-b from-black to-transparent" />

      <Snowfall count={60} />

      {/* Main content */}
      <div
        ref={containerRef}
        onClick={isBooting ? skipIntro : undefined}
        className="relative z-0 w-full h-full p-4 sm:p-8 font-mono pb-16 overflow-auto"
        style={{
          textShadow: '0 0 5px rgba(51, 255, 51, 0.8), 0 0 10px rgba(51, 255, 51, 0.5), 0 0 20px rgba(51, 255, 51, 0.3)',
        }}
      >
        <div className="text-[#33ff33] text-sm sm:text-base leading-relaxed max-w-[650px]">
          {lines.map(line => {
            if (line.kind === 'hr') {
              return (
                <div key={line.id} className="min-h-[1.5em] w-full">
                  <hr className="border-0 border-t border-[#33ff33] opacity-70 w-full" />
                </div>
              )
            }

            if (line.kind === 'menu') {
              const isActiveMenu = line.id === activeMenuId
              return (
                <MenuEntry
                  key={line.id}
                  phase={phase}
                  isActive={isActiveMenu}
                  animate={line.id === animatedMenuId}
                  onCommand={handleCommand}
                  onGrow={scrollToBottom}
                  onReady={handleMenuReady}
                />
              )
            }

            if (line.kind === 'ascii') {
              return (
                <pre
                  key={line.id}
                  title="Long-press or double-click to replay the intro"
                  onPointerDown={startLongPress}
                  onPointerUp={cancelLongPress}
                  onPointerLeave={cancelLongPress}
                  onPointerCancel={cancelLongPress}
                  onDoubleClick={replayIntro}
                  onContextMenu={e => e.preventDefault()}
                  className="text-[#33ff33] text-[2.3vw] sm:text-[8px] md:text-[10px] lg:text-[12px] xl:text-[14px] 2xl:text-[16px] leading-none mt-4 mb-4 animate-fadeIn whitespace-pre overflow-x-auto select-none [-webkit-touch-callout:none]"
                  style={{
                    textShadow: '0 0 10px rgba(51, 255, 51, 0.9), 0 0 20px rgba(51, 255, 51, 0.6), 0 0 40px rgba(51, 255, 51, 0.4)',
                  }}
                >
                  {ASCII_TITLE}
                </pre>
              )
            }

            if (line.kind === 'countdown') {
              return (
                <div key={line.id} className="min-h-[1.5em]">
                  {isLive
                    ? <>{"    IT'S SANTA TIME LET'S GOOOOO "}<span style={{ textShadow: 'none' }}>🎅🎄🎁</span></>
                    : countdownText()}
                </div>
              )
            }

            const text = isLive && line.text
              ? line.text.replace('NOMINAL', 'ELEVATED').replace('STANDBY', 'ACTIVE')
              : line.text

            return (
              <div key={line.id} className={`min-h-[1.5em] ${line.spaced ? 'mb-10' : ''}`}>
                {text}
              </div>
            )
          })}

          {typingText !== null && (
            <div className="min-h-[1.5em]">
              {typingText}
              <span className={cursorVisible ? 'opacity-100' : 'opacity-0'}>█</span>
            </div>
          )}
        </div>

        {/* Input prompt */}
        {activeMenuId && menuReady && (
          <div className="mt-6 text-[#33ff33] text-sm sm:text-base animate-fadeIn">
            <span>READY. </span>
            <span>{userInput}</span>
            <span className={cursorVisible ? 'opacity-100' : 'opacity-0'}>█</span>
          </div>
        )}

        <div className="h-20" />
      </div>

      <AboutDrawer open={isAboutOpen} onClose={closeAbout} />
      <PoppaElfChat isOpen={isPoppaElfOpen} onClose={closePoppaElf} />
    </div>
  )
}

export default function Home() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-black" />}>
      <HomeContent />
    </Suspense>
  )
}
