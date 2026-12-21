'use client'

import { useEffect, useRef } from 'react'

/**
 * Poppa Elf as pixel-art vectors, rebuilt from the original PNG portrait so his
 * mouth and eyes can move. Every "pixel" is a 1×1 unit in the SVG grid.
 *
 * While he talks, the mouth follows the loudness of his voice (from `getLevel`,
 * 0..1). If no level is available, it flaps on a timer instead. He blinks now
 * and then unless the user prefers reduced motion.
 */

type Span = [color: string, x0: number, x1: number]

const C = {
  hat: '#c94a2f',
  hatShade: '#a83b25',
  hatShine: '#e9bfb3',
  green: '#6a754d',
  skin: '#e5a96f',
  skinShade: '#d6905a',
  skinLight: '#ecb67c',
  brow: '#f3e3c6',
  cheek: '#f0894a',
  nose: '#f18a3e',
  noseShade: '#d9622c',
  beard: '#f7e0bc',
  beardShade: '#e2d0b2',
  mustache: '#dcc6a2',
  mouth: '#3a1d14',
  tongue: '#c9584e',
  name: '#d6b787',
}

/** The face, row by row; spans are inclusive. Eyes are left empty (black). */
const FACE: Record<number, Span[]> = {
  1: [[C.hat, 12, 20]],
  2: [[C.hat, 11, 22]],
  3: [[C.hat, 10, 24]],
  4: [[C.hat, 9, 21], [C.hatShine, 22, 23], [C.hat, 24, 25]],
  5: [[C.hat, 9, 20], [C.hatShine, 21, 22], [C.hat, 25, 26]],
  6: [[C.hat, 8, 20], [C.hatShade, 21, 21], [C.hat, 26, 27]],
  7: [[C.green, 7, 24], [C.green, 26, 27]],
  8: [[C.green, 7, 24], [C.green, 26, 27]],
  9: [[C.green, 7, 24]],
  11: [[C.skin, 3, 3], [C.skinLight, 8, 23], [C.skin, 28, 28]],
  12: [[C.skin, 3, 6], [C.skinLight, 8, 8], [C.skin, 9, 9], [C.brow, 10, 13], [C.skin, 14, 17], [C.brow, 18, 21], [C.skin, 22, 22], [C.skinShade, 23, 23], [C.skin, 25, 28]],
  13: [[C.skin, 4, 4], [C.skinShade, 5, 6], [C.skin, 7, 10], [C.skin, 13, 18], [C.skin, 21, 22], [C.skinShade, 23, 23], [C.skin, 24, 24], [C.skinShade, 25, 26], [C.skin, 27, 27]],
  14: [[C.skin, 4, 5], [C.skinShade, 6, 7], [C.skin, 8, 10], [C.skin, 13, 18], [C.skin, 21, 22], [C.skinShade, 23, 25], [C.skin, 26, 27]],
  15: [[C.skin, 5, 10], [C.skin, 13, 13], [C.nose, 14, 17], [C.skin, 18, 18], [C.skin, 21, 22], [C.skinShade, 23, 23], [C.skin, 24, 26]],
  16: [[C.skin, 6, 9], [C.cheek, 10, 11], [C.skin, 12, 12], [C.noseShade, 13, 13], [C.nose, 14, 17], [C.noseShade, 18, 18], [C.skin, 19, 19], [C.cheek, 20, 21], [C.skin, 22, 22], [C.skinShade, 23, 23], [C.skin, 24, 25]],
  17: [[C.beard, 8, 13], [C.noseShade, 14, 17], [C.beard, 18, 22], [C.beardShade, 23, 23]],
  18: [[C.beard, 8, 11], [C.mustache, 12, 19], [C.beard, 20, 22], [C.beardShade, 23, 23]],
  19: [[C.beard, 8, 9], [C.mustache, 10, 21], [C.beard, 22, 22], [C.beardShade, 23, 23]],
  20: [[C.beard, 8, 22], [C.beardShade, 23, 23]],
  21: [[C.beard, 9, 21], [C.beardShade, 22, 22]],
  22: [[C.beard, 9, 21], [C.beardShade, 22, 22]],
  23: [[C.beard, 10, 18], [C.beardShade, 19, 20]],
  24: [[C.green, 5, 7], [C.beard, 11, 16], [C.beardShade, 17, 19], [C.green, 24, 26]],
  25: [[C.green, 4, 8], [C.beardShade, 12, 18], [C.green, 23, 27]],
  26: [[C.green, 4, 5], [C.green, 7, 10], [C.green, 21, 24], [C.green, 26, 27]],
}

/** Eyelids drawn over the eye holes while blinking */
const LIDS: Record<number, Span[]> = {
  13: [[C.skin, 11, 12], [C.skin, 19, 20]],
  14: [[C.skinShade, 11, 12], [C.skinShade, 19, 20]],
  15: [[C.skin, 11, 12], [C.skin, 19, 20]],
}

/** Mouth shapes from closed to wide open, drawn over the beard */
const MOUTHS: Record<number, Span[]>[] = [
  { 20: [[C.mouth, 14, 17]] },
  { 20: [[C.mouth, 13, 18]], 21: [[C.mouth, 14, 17]] },
  { 20: [[C.mouth, 13, 18]], 21: [[C.mouth, 13, 14], [C.tongue, 15, 16], [C.mouth, 17, 18]], 22: [[C.mouth, 14, 17]] },
  {
    19: [[C.mouth, 14, 17]],
    20: [[C.mouth, 13, 18]],
    21: [[C.mouth, 13, 14], [C.tongue, 15, 16], [C.mouth, 17, 18]],
    22: [[C.mouth, 13, 18]],
    23: [[C.mouth, 14, 17]],
  },
]

/** A 4×5 pixel font for his name */
const GLYPHS: Record<string, string[]> = {
  P: ['####', '#..#', '####', '#...', '#...'],
  O: ['####', '#..#', '#..#', '#..#', '####'],
  A: ['####', '#..#', '####', '#..#', '#..#'],
  E: ['####', '#...', '###.', '#...', '####'],
  L: ['#...', '#...', '#...', '#...', '####'],
  F: ['####', '#...', '###.', '#...', '#...'],
}

const FACE_WIDTH = 32
const NAME = 'POPPA ELF'
const NAME_TOP = 28.5
/** The name is drawn on its own grid, scaled down to sit under his collar like the original logo */
const NAME_SCALE = 0.75
const NAME_WIDTH = [...NAME].reduce((width, char, i) => width + (char === ' ' ? 2 : 4) + (i > 0 ? 1 : 0), 0)
const VIEW_WIDTH = FACE_WIDTH + 2
const FACE_X = (VIEW_WIDTH - FACE_WIDTH) / 2
const NAME_X = (VIEW_WIDTH - NAME_WIDTH * NAME_SCALE) / 2

/** Groups spans by colour into one path per colour, so each layer is a few <path>s instead of hundreds of <rect>s */
function toPaths(rows: Record<number, Span[]>, dx = 0, dy = 0): { fill: string; d: string }[] {
  const byColor = new Map<string, string>()
  for (const [row, spans] of Object.entries(rows)) {
    for (const [fill, x0, x1] of spans) {
      const d = `M${x0 + dx} ${Number(row) + dy}h${x1 - x0 + 1}v1h${-(x1 - x0 + 1)}z`
      byColor.set(fill, (byColor.get(fill) ?? '') + d)
    }
  }
  return [...byColor].map(([fill, d]) => ({ fill, d }))
}

function nameRows(): Record<number, Span[]> {
  const rows: Record<number, Span[]> = {}
  let x = 0
  for (const char of NAME) {
    const glyph = GLYPHS[char]
    if (glyph) {
      glyph.forEach((line, y) => {
        ;[...line].forEach((cell, i) => {
          if (cell === '#') (rows[y] ??= []).push([C.name, x + i, x + i])
        })
      })
    }
    x += (char === ' ' ? 2 : 4) + 1
  }
  return rows
}

const FACE_PATHS = toPaths(FACE, FACE_X)
const LID_PATHS = toPaths(LIDS, FACE_X)
const MOUTH_PATHS = MOUTHS.map((mouth) => toPaths(mouth, FACE_X))
const NAME_PATHS = toPaths(nameRows())

/** How long a mouth shape stays put, so it reads as talking rather than flicker */
const MOUTH_HOLD_MS = 70

export default function PoppaElfAvatar({
  talking = false,
  getLevel,
  showName = true,
  className = '',
}: {
  talking?: boolean
  /** Loudness of his voice right now, 0..1, or null if it can't be measured */
  getLevel?: () => number | null
  showName?: boolean
  className?: string
}) {
  const mouthRefs = useRef<(SVGGElement | null)[]>([])
  const lidsRef = useRef<SVGGElement | null>(null)
  const getLevelRef = useRef(getLevel)

  useEffect(() => {
    getLevelRef.current = getLevel
  }, [getLevel])

  // Mouth: follow his voice while talking, closed otherwise. Updates the DOM
  // directly each frame so React doesn't re-render 60 times a second.
  useEffect(() => {
    const show = (frame: number) => {
      mouthRefs.current.forEach((g, i) => g?.setAttribute('visibility', i === frame ? 'visible' : 'hidden'))
    }
    if (!talking) {
      show(0)
      return
    }

    let raf = 0
    let frame = 0
    let lastChange = 0
    let peak = 0.08
    let heardSomething = false
    const startedAt = performance.now()
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (now - lastChange < MOUTH_HOLD_MS) return
      const measured = getLevelRef.current?.() ?? null
      if (measured !== null && measured > 0.01) heardSomething = true
      // A meter that stays silent while he talks isn't hearing him (some browsers can't tap WebRTC audio)
      const level = measured === null || (!heardSomething && now - startedAt > 1500) ? null : measured
      let next: number
      if (level === null) {
        // No audio meter: flap in a loose talking rhythm
        next = Math.random() < 0.25 ? 0 : 1 + Math.floor(Math.random() * 3)
      } else {
        // Scale against his recent loudest so quiet and loud voices both move the mouth
        peak = Math.max(level, peak * 0.995, 0.05)
        const relative = level / peak
        next = relative < 0.15 ? 0 : relative < 0.4 ? 1 : relative < 0.7 ? 2 : 3
      }
      if (next !== frame) {
        frame = next
        lastChange = now
        show(frame)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      show(0)
    }
  }, [talking])

  // Blink every few seconds
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      timer = setTimeout(() => {
        lidsRef.current?.setAttribute('visibility', 'visible')
        timer = setTimeout(() => {
          lidsRef.current?.setAttribute('visibility', 'hidden')
          schedule()
        }, 140)
      }, 2500 + Math.random() * 3500)
    }
    schedule()
    return () => clearTimeout(timer)
  }, [])

  const height = showName ? NAME_TOP + 5 * NAME_SCALE + 0.5 : 27
  return (
    <svg
      viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="Poppa Elf"
      className={className}
    >
      {FACE_PATHS.map((p) => (
        <path key={p.fill} fill={p.fill} d={p.d} />
      ))}
      <g ref={lidsRef} visibility="hidden">
        {LID_PATHS.map((p) => (
          <path key={p.fill} fill={p.fill} d={p.d} />
        ))}
      </g>
      {MOUTH_PATHS.map((paths, i) => (
        <g key={i} ref={(g) => void (mouthRefs.current[i] = g)} visibility={i === 0 ? 'visible' : 'hidden'}>
          {paths.map((p) => (
            <path key={p.fill} fill={p.fill} d={p.d} />
          ))}
        </g>
      ))}
      {showName && (
        <g transform={`translate(${NAME_X} ${NAME_TOP}) scale(${NAME_SCALE})`}>
          {NAME_PATHS.map((p) => (
            <path key={p.fill} fill={p.fill} d={p.d} />
          ))}
        </g>
      )}
    </svg>
  )
}
