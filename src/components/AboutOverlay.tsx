'use client'

import { useEffect, useMemo } from 'react'
import { ABOUT_TEXT, GITHUB_URL } from '@/lib/app-content'

const GLOW = '0 0 5px rgba(51, 255, 51, 0.8), 0 0 10px rgba(51, 255, 51, 0.5), 0 0 20px rgba(51, 255, 51, 0.3)'

/**
 * "About this project" over the menu, like the iOS app's AboutSheet: a fixed
 * header with a close button and the about copy scrolling underneath.
 */
export default function AboutOverlay({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  // The about copy without its title block, which the header already shows
  const lines = useMemo(() => {
    const all = ABOUT_TEXT.split('\n')
    const titleIndex = all.findIndex(line => line.startsWith('ABOUT THE'))
    const body = titleIndex === -1 ? all : all.slice(titleIndex + 3)
    while (body.length > 0 && body[0].trim() === '') body.shift()
    return body
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="About this project"
      className="fixed inset-0 z-40 flex flex-col bg-black font-mono text-[#33ff33] text-sm sm:text-base leading-relaxed animate-fadeIn"
      style={{ textShadow: GLOW }}
    >
      <div className="flex items-center justify-between gap-4 px-4 sm:px-8 py-3">
        <span className="tracking-[0.15em]">ABOUT THIS PROJECT</span>
        <button
          type="button"
          onClick={onClose}
          autoFocus
          className="px-3 py-2 text-xs sm:text-sm tracking-[0.15em] uppercase whitespace-nowrap bg-black text-[#33ff33] border border-[#33ff33] hover:bg-[#33ff33] hover:text-black shadow-[0_0_12px_rgba(51,255,51,0.25)] cursor-pointer transition-colors duration-150"
        >
          [X] CLOSE
        </button>
      </div>
      <hr className="border-0 border-t border-[#33ff33] opacity-50" />
      <div className="flex-1 overflow-auto px-4 sm:px-8 pt-4 pb-16">
        <div className="max-w-[650px]">
          {lines.map((line, i) => {
            if (line === '---') {
              return <hr key={i} className="my-4 border-0 border-t border-[#33ff33] opacity-70" />
            }
            if (line.includes('[GITHUB]')) {
              return (
                <div key={i}>
                  {line.replace('[GITHUB]', '')}
                  <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="underline hover:text-white transition-colors">
                    GitHub
                  </a>
                  .
                </div>
              )
            }
            if (line.trim() === '') return <div key={i} className="h-[1em]" />
            return <p key={i}>{line}</p>
          })}
        </div>
      </div>
    </div>
  )
}
