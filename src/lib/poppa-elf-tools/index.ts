/**
 * Poppa Elf Tools
 *
 * Every tool Poppa Elf can use, shared by the text chat agent and Realtime voice.
 * Tools are built per flight year, so they switch to this year's flight as soon
 * as it's over, even on a server that's been running since before then.
 */

import { recordedFlightYear } from '@/lib/flight-data'
import { createGetStopByNumberTool } from './get-stop-by-number'
import { createSearchStopsByLocationTool } from './search-stops-by-location'
import { createGetStopsByTimeTool } from './get-stops-by-time'
import { createCalculateStatisticsTool } from './calculate-statistics'
import { createFindNearestStopByLocationNameTool } from './find-nearest-stop-by-location-name'
import { createSearchStopsByRegionTool } from './search-stops-by-region'

function createPoppaElfTools(year: number) {
  return [
    createGetStopByNumberTool(year),
    createSearchStopsByLocationTool(year),
    createGetStopsByTimeTool(year),
    createCalculateStatisticsTool(year),
    createFindNearestStopByLocationNameTool(year),
    createSearchStopsByRegionTool(year),
  ]
}

const toolsByYear = new Map<number, ReturnType<typeof createPoppaElfTools>>()

/** Poppa Elf's tools for a flight year (the most recent completed flight by default) */
export function getPoppaElfTools(year = recordedFlightYear()) {
  let tools = toolsByYear.get(year)
  if (!tools) {
    tools = createPoppaElfTools(year)
    toolsByYear.set(year, tools)
  }
  return tools
}
