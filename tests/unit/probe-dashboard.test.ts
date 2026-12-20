import { describe, expect, it } from 'vitest'
import {
	isSnapshotStale,
	nextPollDelayMs,
	PROBE_POLL_BASE_MS,
	PROBE_POLL_MAX_MS,
	shouldRefreshOnResume,
} from '~~/shared/utils/probe-dashboard'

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
	})
})
