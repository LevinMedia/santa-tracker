'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Matches the Tailwind duration-300 on the panel */
const SLIDE_MS = 300

/**
 * A full-screen panel that slides up from the bottom when opened and back down
 * when closed, with the terminal-style title bar used across the site.
 * It stays mounted while sliding out, then unmounts and calls `onClosed`.
 */
export default function Drawer({
  open,
  onClose,
  onClosed,
  title,
  actions,
  children,
}: {
  open: boolean
  onClose: () => void
  /** Called once the panel has finished sliding away */
  onClosed?: () => void
  title: string
  /** Extra buttons shown before CLOSE */
  actions?: ReactNode
  children: ReactNode
}) {
  const [mounted, setMounted] = useState(open)
  const [entered, setEntered] = useState(false)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const onClosedRef = useRef(onClosed)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onClosedRef.current = onClosed
    onCloseRef.current = onClose
  })

  // Mount as soon as it opens (adjusting state during render, not in an effect)
  if (open && !mounted) setMounted(true)
  const shown = open && entered

  useEffect(() => {
    if (!mounted) return
    if (open) {
      // Wait a frame so the browser paints it off-screen first, then slide up
      let inner = 0
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setEntered(true))
      })
      return () => {
        cancelAnimationFrame(outer)
        cancelAnimationFrame(inner)
      }
    }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = setTimeout(
      () => {
        setMounted(false)
        setEntered(false)
        onClosedRef.current?.()
      },
      reduceMotion ? 0 : SLIDE_MS
    )
    return () => clearTimeout(timer)
  }, [open, mounted])

  // Escape closes; focus moves into the panel so keyboard users land inside it
  useEffect(() => {
    if (!open || !mounted) return
    if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, mounted])

  if (!mounted) return null

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      className={`fixed inset-0 z-[1002] h-[100dvh] max-h-[100dvh] font-mono outline-none
        transition-transform duration-300 ease-out motion-reduce:transition-none
        ${shown ? 'translate-y-0' : 'translate-y-full'}`}
    >
      <div className="h-full flex flex-col bg-black border border-[#33ff33]/60">
        <div className="flex-shrink-0 flex items-center justify-between px-3 py-2 bg-[#33ff33]/10 border-b border-[#33ff33]/40">
          <div className="flex items-center gap-2">
            <div className="flex gap-1" aria-hidden="true">
              <div className="w-2.5 h-2.5 rounded-full bg-[#33ff33]/40 border border-[#33ff33]/60" />
              <div className="w-2.5 h-2.5 rounded-full bg-[#33ff33]/40 border border-[#33ff33]/60" />
              <div className="w-2.5 h-2.5 rounded-full bg-[#33ff33]/40 border border-[#33ff33]/60" />
            </div>
            <span className="text-[#33ff33] text-xs uppercase tracking-wider">{title}</span>
          </div>
          <div className="flex items-center gap-2">
            {actions}
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 bg-[#33ff33] text-black border border-[#33ff33] hover:bg-black hover:text-[#33ff33] transition-colors text-xs px-2 py-1 cursor-pointer"
            >
              CLOSE
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  )
}
