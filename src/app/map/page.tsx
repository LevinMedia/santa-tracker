import { FLIGHT_END, FLIGHT_START, LIVE_FLIGHT_FILE } from '@/lib/flight-window'
import { currentFlightYear, previousFlightYear } from '@/lib/app-content'
import MapPageClient from './MapPageClient'

interface MapPageProps {
  searchParams: Promise<{
    flight?: string
    mode?: 'replay' | 'live'
  }>
}

export default async function MapPage({ searchParams }: MapPageProps) {
  const params = await searchParams
  const now = Date.now()
  const inLiveWindow = now >= FLIGHT_START && now <= FLIGHT_END

  // A bare /map follows the home menu: the live flight while Santa is flying, this year's
  // replay once he's done, and last year's replay before then (never this year's route early)
  if (!params.flight) {
    if (inLiveWindow) return <MapPageClient flightParam={LIVE_FLIGHT_FILE} mode="live" />
    const year = now > FLIGHT_END ? currentFlightYear : previousFlightYear
    return <MapPageClient flightParam={`${year}_santa_tracker`} mode="replay" />
  }

  const flightParam = params.flight
  const isLiveFlight = flightParam === LIVE_FLIGHT_FILE
  const mode = params.mode === 'live' && isLiveFlight && !inLiveWindow ? 'replay' : params.mode || 'replay'

  return <MapPageClient flightParam={flightParam} mode={mode} />
}
