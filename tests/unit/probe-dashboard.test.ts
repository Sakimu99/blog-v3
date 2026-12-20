import { describe, expect, it } from 'vitest'
import {
	buildTrendLinePath,
	isSnapshotStale,
	nextPollDelayMs,
	PROBE_FETCH_TIMEOUT_MS,
	PROBE_POLL_BASE_MS,
	PROBE_POLL_MAX_MS,
	shouldRefreshOnResume,
} from '~~/shared/utils/probe-dashboard'

const svgStartRe = /^M0\.0 /
const svgYCoordRe = /[ML][\d.]+ (-?[\d.]+)/g

describe('probe dashboard polling & staleness', () => {
	it('backs off exponentially on consecutive failures and caps at 5 minutes', () => {
		expect(nextPollDelayMs(0)).toBe(PROBE_POLL_BASE_MS)
		expect(nextPollDelayMs(1)).toBe(120_000)
		expect(nextPollDelayMs(2)).toBe(240_000)
		expect(nextPollDelayMs(3)).toBe(PROBE_POLL_MAX_MS)
		expect(nextPollDelayMs(10)).toBe(PROBE_POLL_MAX_MS)
	})

	it('marks snapshots stale only past the 3-minute online window', () => {
		const now = 1_700_000_000_000
		expect(isSnapshotStale(null, now)).toBe(false)
		expect(isSnapshotStale(now - 60_000, now)).toBe(false)
		expect(isSnapshotStale(now - 180_000, now)).toBe(false)
		expect(isSnapshotStale(now - 180_001, now)).toBe(true)
	})

	it('refreshes on tab resume when missing or older than one poll cycle', () => {
		const now = 1_700_000_000_000
		expect(shouldRefreshOnResume(null, now)).toBe(true)
		expect(shouldRefreshOnResume(now - 30_000, now)).toBe(false)
		expect(shouldRefreshOnResume(now - 60_000, now)).toBe(true)
		expect(PROBE_FETCH_TIMEOUT_MS).toBe(10_000)
	})

	it('scales SVG trend line Y coordinates proportionally to viewBox height without clipping', () => {
		// Regression: height=54 latency chart previously subtracted up to 100 from 54 (y=-33!)
		const latencyPath = buildTrendLinePath([38.4, 50, 100], 115, 54)
		expect(latencyPath).toMatch(svgStartRe)
		const yValues = Array.from(latencyPath.matchAll(svgYCoordRe), m => Number(m[1]))
		expect(yValues).toHaveLength(3)
		for (const y of yValues) {
			expect(y).toBeGreaterThanOrEqual(0)
			expect(y).toBeLessThanOrEqual(54)
		}

		// Disconnected null gaps restart with M and invalid inputs return empty string
		expect(buildTrendLinePath([0, null, 100], 100, 100)).toBe('M0.0 100.0 M600.0 0.0')
		expect(buildTrendLinePath([50], 100, 100)).toBe('')
		expect(buildTrendLinePath([10, 20], 0, 54)).toBe('')
	})
})
