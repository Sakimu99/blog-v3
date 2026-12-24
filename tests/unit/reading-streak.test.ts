import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import { describe, expect, it } from 'vitest'
import {
	computeReadingStreakHeatmap,
	DEFAULT_READING_HEATMAP_DAYS,
	formatReadingHeatmapCellLabel,
	mapReadingCountToLevel,
} from '../../app/utils/readingStreak'

function bjMs(isoWithOffset: string): number {
	return Date.parse(isoWithOffset)
}

describe('mapReadingCountToLevel & formatReadingHeatmapCellLabel', () => {
	it('maps counts deterministically onto 5 levels (0..4) and formats labels cleanly', () => {
		expect(mapReadingCountToLevel(-1)).toBe(0)
		expect(mapReadingCountToLevel(Number.NaN)).toBe(0)
		expect(mapReadingCountToLevel(0)).toBe(0)
		expect(mapReadingCountToLevel(1)).toBe(1)
		expect(mapReadingCountToLevel(2)).toBe(2)
		expect(mapReadingCountToLevel(3)).toBe(3)
		expect(mapReadingCountToLevel(4)).toBe(4)
		expect(mapReadingCountToLevel(9)).toBe(4)

		expect(formatReadingHeatmapCellLabel({ dateKey: '2026-12-25', count: 0, finishedCount: 0 }))
			.toBe('2026-12-25：暂无阅读记录')
		expect(formatReadingHeatmapCellLabel({ dateKey: '2026-12-25', count: 2, finishedCount: 0 }))
			.toBe('2026-12-25：阅读 2 篇')
		expect(formatReadingHeatmapCellLabel({ dateKey: '2026-12-25', count: 3, finishedCount: 2 }))
			.toBe('2026-12-25：阅读 3 篇（完读 2 篇）')
	})
})

describe('computeReadingStreakHeatmap', () => {
	it('handles empty history safely with exact 28-day window conservation', () => {
		const nowMs = bjMs('2026-12-25T10:00:00+08:00')
		const res = computeReadingStreakHeatmap([], { nowMs })

		expect(res.days).toBe(DEFAULT_READING_HEATMAP_DAYS)
		expect(res.cells).toHaveLength(28)
		expect(res.cells[0]?.dateKey).toBe('2026-11-28')
		expect(res.cells[27]?.dateKey).toBe('2026-12-25')
		expect(res.cells[27]?.isToday).toBe(true)
		expect(res.cells.filter(c => c.isToday)).toHaveLength(1)
		expect(res.cells.every(c => c.count === 0 && c.finishedCount === 0 && c.level === 0)).toBe(true)

		expect(res.totalReadsInWindow).toBe(0)
		expect(res.activeDaysLast7).toBe(0)
		expect(res.activeDaysLast28).toBe(0)
		expect(res.currentStreakDays).toBe(0)
		expect(res.longestStreakDays).toBe(0)
		expect(res.finishedLast28).toBe(0)
		expect(res.activeRatePct).toBe(0)
	})

	it('computes active streak including today, intensity levels 0..4, and finished counts accurately', () => {
		const nowMs = bjMs('2026-12-25T20:00:00+08:00')
		const history: ReadingHistoryEntry[] = [
			// Today (2026-12-25): 4 distinct articles -> level 4 (2 finished >= 95%)
			{ path: '/2026/a1', title: 'A1', progressPct: 100, visitedAt: bjMs('2026-12-25T09:00:00+08:00') },
			{ path: '/2026/a2', title: 'A2', progressPct: 95, visitedAt: bjMs('2026-12-25T11:00:00+08:00') },
			{ path: '/2026/a3', title: 'A3', progressPct: 60, visitedAt: bjMs('2026-12-25T14:00:00+08:00') },
			{ path: '/2026/a4', title: 'A4', progressPct: 15, visitedAt: bjMs('2026-12-25T18:00:00+08:00') },
			// Duplicate path with trailing slash should not double-count
			{ path: '/2026/a1/', title: 'A1 dup', progressPct: 40, visitedAt: bjMs('2026-12-25T08:00:00+08:00') },
			// Yesterday (2026-12-24): 3 articles -> level 3 (1 finished)
			{ path: '/2026/b1', title: 'B1', progressPct: 98, visitedAt: bjMs('2026-12-24T23:55:00+08:00') },
			{ path: '/2026/b2', title: 'B2', progressPct: 50, visitedAt: bjMs('2026-12-24T12:00:00+08:00') },
			{ path: '/2026/b3', title: 'B3', progressPct: 20, visitedAt: bjMs('2026-12-24T00:05:00+08:00') },
			// 2 days ago (2026-12-23): 2 articles -> level 2 (0 finished)
			{ path: '/2026/c1', title: 'C1', progressPct: 94, visitedAt: bjMs('2026-12-23T21:00:00+08:00') },
			{ path: '/2026/c2', title: 'C2', progressPct: 30, visitedAt: bjMs('2026-12-23T10:00:00+08:00') },
			// Earlier 5-day streak (2026-12-05..2026-12-09): 1 article each -> level 1
			{ path: '/2026/d1', title: 'D1', progressPct: 100, visitedAt: bjMs('2026-12-05T10:00:00+08:00') },
			{ path: '/2026/d2', title: 'D2', progressPct: 50, visitedAt: bjMs('2026-12-06T10:00:00+08:00') },
			{ path: '/2026/d3', title: 'D3', progressPct: 100, visitedAt: bjMs('2026-12-07T10:00:00+08:00') },
			{ path: '/2026/d4', title: 'D4', progressPct: 40, visitedAt: bjMs('2026-12-08T10:00:00+08:00') },
			{ path: '/2026/d5', title: 'D5', progressPct: 20, visitedAt: bjMs('2026-12-09T10:00:00+08:00') },
		]

		const res = computeReadingStreakHeatmap(history, { nowMs })
		const byDate = new Map(res.cells.map(c => [c.dateKey, c]))

		expect(res.cells).toHaveLength(28)
		expect(byDate.get('2026-12-25')).toMatchObject({ count: 4, finishedCount: 2, level: 4, isToday: true })
		expect(byDate.get('2026-12-24')).toMatchObject({ count: 3, finishedCount: 1, level: 3, isToday: false })
		expect(byDate.get('2026-12-23')).toMatchObject({ count: 2, finishedCount: 0, level: 2, isToday: false })
		expect(byDate.get('2026-12-05')).toMatchObject({ count: 1, finishedCount: 1, level: 1 })
		expect(byDate.get('2026-12-22')).toMatchObject({ count: 0, finishedCount: 0, level: 0 })

		expect(res.activeDaysLast7).toBe(3)
		expect(res.activeDaysLast28).toBe(8)
		expect(res.currentStreakDays).toBe(3)
		expect(res.longestStreakDays).toBe(5)
		expect(res.finishedLast28).toBe(5)
		expect(res.totalReadsInWindow).toBe(14)
		expect(res.activeRatePct).toBe(Math.round((8 / 28) * 100))
	})

	it('preserves streak when yesterday was active (today not yet read) and breaks when both today and yesterday are idle', () => {
		const nowMs = bjMs('2026-03-03T09:00:00+08:00')

		// Cross-month streak: 2026-02-27, 2026-02-28, 2026-03-01, 2026-03-02 (yesterday) -> 4-day current streak
		const yesterdayActive = computeReadingStreakHeatmap([
			{ path: '/2026/m1', title: 'M1', progressPct: 100, visitedAt: bjMs('2026-02-27T20:00:00+08:00') },
			{ path: '/2026/m2', title: 'M2', progressPct: 80, visitedAt: bjMs('2026-02-28T23:50:00+08:00') },
			{ path: '/2026/m3', title: 'M3', progressPct: 60, visitedAt: bjMs('2026-03-01T00:10:00+08:00') },
			{ path: '/2026/m4', title: 'M4', progressPct: 100, visitedAt: bjMs('2026-03-02T18:00:00+08:00') },
		], { nowMs })

		expect(yesterdayActive.cells).toHaveLength(28)
		expect(yesterdayActive.cells[0]?.dateKey).toBe('2026-02-04')
		expect(yesterdayActive.cells[27]?.dateKey).toBe('2026-03-03')
		expect(yesterdayActive.currentStreakDays).toBe(4)
		expect(yesterdayActive.longestStreakDays).toBe(4)
		expect(yesterdayActive.activeDaysLast7).toBe(4)

		// Broken streak: last read was 2 days ago (2026-03-01)
		const broken = computeReadingStreakHeatmap([
			{ path: '/2026/m1', title: 'M1', progressPct: 100, visitedAt: bjMs('2026-02-27T20:00:00+08:00') },
			{ path: '/2026/m2', title: 'M2', progressPct: 80, visitedAt: bjMs('2026-02-28T23:50:00+08:00') },
			{ path: '/2026/m3', title: 'M3', progressPct: 60, visitedAt: bjMs('2026-03-01T00:10:00+08:00') },
		], { nowMs })

		expect(broken.currentStreakDays).toBe(0)
		expect(broken.longestStreakDays).toBe(3)
		expect(broken.activeDaysLast7).toBe(3)
	})

	it('respects Asia/Shanghai midnight boundary and ignores invalid, out-of-window, and future timestamps', () => {
		const nowMs = bjMs('2026-12-25T12:00:00+08:00')
		const history = [
			// 2026-12-24T16:05:00Z === 2026-12-25 00:05:00+08:00 (today in Beijing!)
			{ path: '/2026/bj-today', title: 'BJ Today', progressPct: 100, visitedAt: Date.parse('2026-12-24T16:05:00.000Z') },
			// 2026-12-24T15:55:00Z === 2026-12-24 23:55:00+08:00 (yesterday in Beijing!)
			{ path: '/2026/bj-yest', title: 'BJ Yesterday', progressPct: 40, visitedAt: Date.parse('2026-12-24T15:55:00.000Z') },
			// Outside 28-day window (29 days ago: 2026-11-27)
			{ path: '/2026/old', title: 'Old', progressPct: 100, visitedAt: bjMs('2026-11-27T23:59:59+08:00') },
			// Future day (2026-12-26)
			{ path: '/2026/future', title: 'Future', progressPct: 100, visitedAt: bjMs('2026-12-26T00:01:00+08:00') },
			// Malformed timestamps & invalid paths
			{ path: '/2026/bad-nan', title: 'NaN', progressPct: 100, visitedAt: Number.NaN },
			{ path: '/2026/bad-zero', title: 'Zero', progressPct: 100, visitedAt: 0 },
			{ path: '/2026/bad-neg', title: 'Neg', progressPct: 100, visitedAt: -1000 },
			{ path: '/2026/bad-huge', title: 'Huge', progressPct: 100, visitedAt: 9e16 },
			{ path: 'https://evil.example/x', title: 'BadPath', progressPct: 100, visitedAt: nowMs },
		] as ReadingHistoryEntry[]

		const res = computeReadingStreakHeatmap(history, { nowMs })
		expect(res.cells).toHaveLength(28)
		expect(res.totalReadsInWindow).toBe(2)
		expect(res.activeDaysLast28).toBe(2)
		expect(res.activeDaysLast7).toBe(2)
		expect(res.currentStreakDays).toBe(2)
		expect(res.longestStreakDays).toBe(2)
		expect(res.finishedLast28).toBe(1)

		const todayCell = res.cells[27]!
		const yestCell = res.cells[26]!
		expect(todayCell.dateKey).toBe('2026-12-25')
		expect(todayCell.count).toBe(1)
		expect(todayCell.finishedCount).toBe(1)
		expect(yestCell.dateKey).toBe('2026-12-24')
		expect(yestCell.count).toBe(1)
		expect(yestCell.finishedCount).toBe(0)
	})
})
