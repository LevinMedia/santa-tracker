/**
 * Copy and timing for the terminal home screen.
 *
 * Shared by the web home page and the iOS app (through /api/app-config), so
 * seasonal text changes in one place and ships with a normal deploy.
 */

import { LIVE_FLIGHT_FILE } from '@/lib/flight-window'

export const DONATE_URL = 'https://give.michaeljfox.org/give/f6860349/#!/donation/checkout'
export const GITHUB_URL = 'https://github.com/LevinMedia/santa-tracker'

export const ANNOUNCEMENT_TEXT = "2025 Santa Tracker will activate as soon as elevated levels of magic are detected at or around the North Pole on December 25th, 2025. Check back then! Until then, catch the 2024 replay below, or chat with Poppa Elf, the wise old elf who helps answer questions about Santa's journey.\n\nLast but certainly not least, as you celebrate this holiday season, consider supporting families affected by Parkinson's Disease. A gift to the Michael J. Fox Foundation funds critical research and brings hope for a cure."

export const ANNOUNCEMENT_TEXT_LIVE = "As you celebrate this holiday season, consider supporting families affected by Parkinson's Disease. A gift to the Michael J. Fox Foundation funds critical research and brings hope for a cure."

export const ANNOUNCEMENT_TEXT_COMPLETE = "Thanks for visiting the Live Santa Tracker Mega 7000 HD. Santa's journey is complete for this year, but you can catch the replay below. We'll see you next December! As you celebrate this holiday season, consider supporting families affected by Parkinson's Disease. A gift to the Michael J. Fox Foundation funds critical research and brings hope for a cure."

export const ASCII_TITLE = `
  LIVE
 ███████╗ █████╗ ███╗   ██╗████████╗ █████╗ 
 ██╔════╝██╔══██╗████╗  ██║╚══██╔══╝██╔══██╗
 ███████╗███████║██╔██╗ ██║   ██║   ███████║
 ╚════██║██╔══██║██║╚██╗██║   ██║   ██╔══██║
 ███████║██║  ██║██║ ╚████║   ██║   ██║  ██║
 ╚══════╝╚═╝  ╚═╝╚═╝  ╚═══╝   ╚═╝   ╚═╝  ╚═╝
                                            
 ████████╗██████╗  █████╗  ██████╗██╗  ██╗███████╗██████╗ 
 ╚══██╔══╝██╔══██╗██╔══██╗██╔════╝██║ ██╔╝██╔════╝██╔══██╗
    ██║   ██████╔╝███████║██║     █████╔╝ █████╗  ██████╔╝
    ██║   ██╔══██╗██╔══██║██║     ██╔═██╗ ██╔══╝  ██╔══██╗
    ██║   ██║  ██║██║  ██║╚██████╗██║  ██╗███████╗██║  ██║
    ╚═╝   ╚═╝  ╚═╝╚═╝  ╚═╝ ╚═════╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝
    MEGA 7000 HD
`

export interface BootLine {
  text: string
  delay: number
  isCommand?: boolean
}

export interface MenuItem {
  text?: string
  delay: number
  type?: 'hr' | 'countdown'
  isSecurityBypass?: boolean
}

export interface CommandOption {
  key: string
  label: string
  href: string
  delay: number
  external?: boolean
}

export const BOOT_SEQUENCE: BootLine[] = [
  { text: '**** LEVINMEDIA_OS BOOT SEQUENCE ****', delay: 0 },
  { text: '', delay: 100 },
  { text: '64K RAM SYSTEM  38911 BASIC BYTES FREE', delay: 200 },
  { text: '', delay: 300 },
  { text: 'READY.', delay: 500 },
  { text: 'LOAD "SANTA_TRACKER",8,1', delay: 800, isCommand: true },
]

export const currentFlightYear = Number(LIVE_FLIGHT_FILE.split('_')[0])
export const previousFlightYear = currentFlightYear - 1

export const MENU_ITEMS: MenuItem[] = [
  { type: 'hr', delay: 2200 },
  { text: '', delay: 2300 },
  { text: '    GLOBAL SANTA TRACKING SYSTEM v0.1', delay: 2400 },
  { text: '', delay: 2600 },
  { type: 'hr', delay: 2700 },
  { text: '', delay: 2800 },
  { text: '    ACCESSING NORAD MAINFRAME...', delay: 3000 },
  { text: '    正在连接中国的远程雷达与空中预警指挥网络……', delay: 3300 },
  { text: '    Подключение к системе раннего предупреждения и противовоздушной обороны ВКС…', delay: 3600 },
  { text: '    BYPASSING SECURITY PROTOCOLS', delay: 3900, isSecurityBypass: true },
  { text: '', delay: 7200 },
  { text: '    DETECTING NORTH POLE MAGIC LEVELS..... NOMINAL', delay: 7400 },
  { text: '    SYSTEM STATUS........ STANDBY ', delay: 7600 },
  { type: 'countdown', delay: 7800 },
  { text: '', delay: 8000 },
  { type: 'hr', delay: 8100 },
  { text: '', delay: 8200 },
]

export const COMMAND_OPTIONS: CommandOption[] = [
  {
    key: '5',
    label: `Watch ${currentFlightYear} Santa tracker replay`,
    href: `/map?flight=${currentFlightYear}_santa_tracker&mode=replay`,
    delay: 5200,
  },
  {
    key: 'R',
    label: `Watch ${previousFlightYear} Santa tracker replay`,
    href: `/map?flight=${previousFlightYear}_santa_tracker&mode=replay`,
    delay: 5250,
  },
  { key: 'P', label: 'ASK POPPA ELF (FAQ)', href: '#', delay: 5300 },
  { key: 'D', label: "Donate for Parkinson's research", href: DONATE_URL, delay: 5350, external: true },
  { key: 'S', label: 'SHARE SANTA TRACKER', href: '/share', delay: 5400 },
  { key: 'A', label: 'ABOUT THIS PROJECT', href: '/about', delay: 5450 },
  { key: 'Q', label: 'QUIT', href: '/quit', delay: 5500 },
]

export const ABOUT_TEXT = `---

ABOUT THE SANTA TRACKER MEGA 7000 HD

---

Hi, I'm David, creator of this site. I'm a software designer, and as of late, a vibe coding enthusiast. (Developing software totally with AI.) People are rightfully nervous about AI and what it means for our future. The doomers say it will destroy us. The accelerationists say it will save us. The truth, as always, is probably somewhere in between.

But here's the thing—I believe AI can be used for GOOD.

Case in point: this website.

Using a combination of large language models, neural network inference, and what I can only describe as "aggressive prompt engineering," I was able to breach the classified intelligence databases of 14 sovereign nations to obtain irrefutable proof of something humanity has debated for centuries:

SANTA CLAUS IS REAL.

The data was scattered across NSA servers, MI6 archives, FSB cold storage, and a surprisingly unsecured Raspberry Pi in the basement of the Finnish Security Intelligence Service. But AI helped me piece it together—48,000+ verified delivery coordinates, precise timestamps, even weather conditions at each stop.

The historical flight data you see here represents Santa's ACTUAL route from last year (2024), reconstructed from classified satellite imagery, radar signatures, and thousands of civilian eyewitness reports aggregated from social media. Now, obviously, Santa got wind of what I'd done, but he thought it was pretty funny. Rather than putting me on the naughty list, he voulenteered Poppa Elf to help answer questions from vistors on this site.

For the LIVE tracker, I've established unauthorized access to the combined spy satellite networks of the United States, China, and Russia. Turns out they've ALL been tracking Santa for decades—they just never compared notes. The Cold War was really about who could get Santa's gift list first.

So yes, AI is powerful. Yes, it can be dangerous. But it can also be used to finally answer the questions that matter most.

Ho ho ho.

---

Built with love, caffeine, and questionable use of military intelligence. Created by a human, assisted by AI.

[GITHUB] IYKYK.

---`
