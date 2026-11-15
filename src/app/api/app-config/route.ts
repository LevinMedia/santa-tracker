import { NextResponse } from 'next/server'
import { FLIGHT_END, FLIGHT_START, LIVE_FLIGHT_FILE } from '@/lib/flight-window'
import {
  ABOUT_TEXT,
  ANNOUNCEMENT_TEXT,
  ANNOUNCEMENT_TEXT_COMPLETE,
  ANNOUNCEMENT_TEXT_LIVE,
  ASCII_TITLE,
  BOOT_SEQUENCE,
  COMMAND_OPTIONS,
  currentFlightYear,
  DONATE_URL,
  GITHUB_URL,
  MENU_ITEMS,
  previousFlightYear,
} from '@/lib/app-content'

/**
 * Everything the iOS app needs to draw the home screen and decide whether
 * Santa is live, built from the same constants as the web home page.
 *
 * The flight window is baked in at build time, so this only changes when the
 * site is redeployed.
 */
export const dynamic = 'force-static'

export function GET() {
  return NextResponse.json(
    {
      version: 1,
      flight: {
        liveFlightFile: LIVE_FLIGHT_FILE,
        start: FLIGHT_START,
        end: FLIGHT_END,
        currentYear: currentFlightYear,
        previousYear: previousFlightYear,
      },
      announcements: {
        beforeFlight: ANNOUNCEMENT_TEXT,
        live: ANNOUNCEMENT_TEXT_LIVE,
        complete: ANNOUNCEMENT_TEXT_COMPLETE,
      },
      asciiTitle: ASCII_TITLE,
      bootSequence: BOOT_SEQUENCE,
      menuItems: MENU_ITEMS,
      commandOptions: COMMAND_OPTIONS,
      aboutText: ABOUT_TEXT,
      links: {
        donate: DONATE_URL,
        github: GITHUB_URL,
      },
    },
    { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600' } }
  )
}
