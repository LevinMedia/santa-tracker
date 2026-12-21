'use client'

import Drawer from '@/components/Drawer'
import { ABOUT_TEXT, GITHUB_URL } from '@/lib/app-content'

/** "About this project", in a drawer that slides up over the terminal */
export default function AboutDrawer({
  open,
  onClose,
  onClosed,
}: {
  open: boolean
  onClose: () => void
  onClosed?: () => void
}) {
  // Same markup conventions the terminal used: "---" is a divider, [GITHUB] becomes the link
  const blocks = ABOUT_TEXT.split('\n').filter((line, i, lines) => line !== '' || lines[i - 1] !== '')

  return (
    <Drawer open={open} onClose={onClose} onClosed={onClosed} title="ABOUT THIS PROJECT">
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin p-4 pb-10">
        <div className="w-full max-w-3xl mx-auto text-[#33ff33] text-sm sm:text-base leading-relaxed">
          {blocks.map((line, i) => {
            if (line === '---') return <hr key={i} className="border-0 border-t border-[#33ff33] opacity-70 my-4" />
            if (line === '') return <div key={i} className="h-4" />
            if (line.includes('[GITHUB]')) {
              return (
                <p key={i}>
                  {line.replace('[GITHUB]', '')}
                  <a
                    href={GITHUB_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-white transition-colors"
                  >
                    GitHub
                  </a>
                  .
                </p>
              )
            }
            return <p key={i}>{line}</p>
          })}
        </div>
      </div>
    </Drawer>
  )
}
