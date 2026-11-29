/**
 * Poppa Elf Tools
 * 
 * Central export for all Poppa Elf agent tools.
 * Import tools from here to add them to the agent.
 */

export { getStopByNumberTool } from './get-stop-by-number'
export { searchStopsByLocationTool } from './search-stops-by-location'
export { getStopsByTimeTool } from './get-stops-by-time'
export { calculateStatisticsTool } from './calculate-statistics'
export { findNearestStopByLocationNameTool } from './find-nearest-stop-by-location-name'
export { searchStopsByRegionTool } from './search-stops-by-region'


import { getStopByNumberTool } from './get-stop-by-number'
import { searchStopsByLocationTool } from './search-stops-by-location'
import { getStopsByTimeTool } from './get-stops-by-time'
import { calculateStatisticsTool } from './calculate-statistics'
import { findNearestStopByLocationNameTool } from './find-nearest-stop-by-location-name'
import { searchStopsByRegionTool } from './search-stops-by-region'

// Every tool Poppa Elf can use, shared by the text chat agent and Realtime voice
export const poppaElfTools = [
  getStopByNumberTool,
  searchStopsByLocationTool,
  getStopsByTimeTool,
  calculateStatisticsTool,
  findNearestStopByLocationNameTool,
  searchStopsByRegionTool,
]
