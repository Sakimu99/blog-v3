import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import { describe, expect, it } from 'vitest'
import {
	filterArticlesByTagsIntersection,
	hasArchiveTagSelected,
	MAX_ARCHIVE_SELECTED_TAGS,
	parseArchiveTagList,
	serializeArchiveTagList,
	toggleArchiveTagSelection,
} from '../../app/utils/archiveTags'
import {
	parseReaderBackup,
	READER_BACKUP_FORMAT,
	serializeReaderBackup,
} from '../../shared/utils/reader-backup'
import {
	computeMonthlyReadingGoalProgress,
	DEFAULT_MONTHLY_READING_GOAL,
	MAX_MONTHLY_READING_GOAL,
	MAX_READING_GOAL_STORAGE_BYTES,
	MIN_MONTHLY_READING_GOAL,
	normalizeMonthlyReadingGoal,
	READING_GOAL_STORAGE_KEY,
	tryReadMonthlyReadingGoal,
	writeMonthlyReadingGoal,
} from '../../shared/utils/reading-goal'

function bjMs(isoWithOffset: string): number {
	return Date.parse(isoWithOffset)
}

describe('monthly reading goal storage, clamping, pace & backup compatibility', () => {
	it('clamps monthly goal into [1, 30], guards throwing/oversized storage, and roundtrips cleanly', () => {
		expect(normalizeMonthlyReadingGoal(undefined)).toBe(DEFAULT_MONTHLY_READING_GOAL)
		expect(normalizeMonthlyReadingGoal('bad')).toBe(DEFAULT_MONTHLY_READING_GOAL)
		expect(normalizeMonthlyReadingGoal(0)).toBe(MIN_MONTHLY_READING_GOAL)
		expect(normalizeMonthlyReadingGoal(-5)).toBe(MIN_MONTHLY_READING_GOAL)
		expect(normalizeMonthlyReadingGoal(99)).toBe(MAX_MONTHLY_READING_GOAL)
		expect(normalizeMonthlyReadingGoal('7')).toBe(7)

		const store = new Map<string, string>()
		const mockStorage: Pick<Storage, 'getItem' | 'setItem'> = {
			getItem: key => store.get(key) ?? null,
			setItem: (key, val) => { store.set(key, val) },
		}

		expect(tryReadMonthlyReadingGoal(mockStorage)).toEqual({ ok: true, targetCount: DEFAULT_MONTHLY_READING_GOAL })
		expect(writeMonthlyReadingGoal(8, mockStorage)).toBe(true)
		expect(store.get(READING_GOAL_STORAGE_KEY)).toBe('{"targetCount":8}')
		expect(tryReadMonthlyReadingGoal(mockStorage)).toEqual({ ok: true, targetCount: 8 })

		// Oversized payload ignored safely
		store.set(READING_GOAL_STORAGE_KEY, ' '.repeat(MAX_READING_GOAL_STORAGE_BYTES + 10))
		expect(tryReadMonthlyReadingGoal(mockStorage)).toEqual({ ok: true, targetCount: DEFAULT_MONTHLY_READING_GOAL })

		// Restricted/throwing storage falls back cleanly without throwing
		const throwingStorage: Pick<Storage, 'getItem' | 'setItem'> = {
			getItem: () => { throw new Error('SecurityError') },
			setItem: () => { throw new Error('QuotaExceededError') },
		}
		expect(tryReadMonthlyReadingGoal(throwingStorage)).toEqual({ ok: false, targetCount: DEFAULT_MONTHLY_READING_GOAL })
		expect(writeMonthlyReadingGoal(6, throwingStorage)).toBe(false)
	})

	it('computes UTC+8 monthly finished counts, cross-month isolation, and ahead/on_track/behind/achieved pace', () => {
		const midMonthMs = bjMs('2026-12-15T12:00:00+08:00')
		const history: ReadingHistoryEntry[] = [
			// Current month (Dec 2026 in UTC+8): 2026-11-30T16:30Z === 2026-12-01 00:30+08:00 (finished)
			{ path: '/2026/a', title: 'A', progressPct: 100, visitedAt: Date.parse('2026-11-30T16:30:00.000Z') },
			// Duplicate path should not double count
			{ path: '/2026/a/', title: 'A dup', progressPct: 95, visitedAt: Date.parse('2026-11-30T16:10:00.000Z') },
			// Current month finished #2
			{ path: '/2026/b', title: 'B', progressPct: 95, visitedAt: bjMs('2026-12-10T10:00:00+08:00') },
			// Current month in-progress (< 95%, not finished)
			{ path: '/2026/c', title: 'C', progressPct: 80, visitedAt: bjMs('2026-12-12T10:00:00+08:00') },
			// Prior month (Nov 30 23:50+08:00 === 2026-11-30T15:50Z) -> excluded
			{ path: '/2026/prev', title: 'Prev', progressPct: 100, visitedAt: Date.parse('2026-11-30T15:50:00.000Z') },
			// Future day in month -> excluded
			{ path: '/2026/future', title: 'Future', progressPct: 100, visitedAt: bjMs('2026-12-20T10:00:00+08:00') },
		]

		// Target 4 on Dec 15 (monthRatio = 15/31 = 0.484): 2/4 = 0.50 -> on_track
		const onTrack = computeMonthlyReadingGoalProgress(history, 4, { nowMs: midMonthMs })
		expect(onTrack.monthKey).toBe('2026-12')
		expect(onTrack.daysInMonth).toBe(31)
		expect(onTrack.dayOfMonth).toBe(15)
		expect(onTrack.daysRemainingInMonth).toBe(16)
		expect(onTrack.finishedCount).toBe(2)
		expect(onTrack.activeReadsCount).toBe(3)
		expect(onTrack.remainingCount).toBe(2)
		expect(onTrack.completionPct).toBe(50)
		expect(onTrack.paceStatus).toBe('on_track')

		// Target 2 -> achieved
		const achieved = computeMonthlyReadingGoalProgress(history, 2, { nowMs: midMonthMs })
		expect(achieved.paceStatus).toBe('achieved')
		expect(achieved.remainingCount).toBe(0)
		expect(achieved.completionPct).toBe(100)

		// Early month (Dec 5, monthRatio = 5/31 = 0.161): 2/4 = 0.50 -> ahead
		const ahead = computeMonthlyReadingGoalProgress([
			{ path: '/2026/a', title: 'A', progressPct: 100, visitedAt: bjMs('2026-12-02T10:00:00+08:00') },
			{ path: '/2026/b', title: 'B', progressPct: 98, visitedAt: bjMs('2026-12-04T10:00:00+08:00') },
		], 4, { nowMs: bjMs('2026-12-05T12:00:00+08:00') })
		expect(ahead.paceStatus).toBe('ahead')

		// Late month (Dec 25, monthRatio = 25/31 = 0.806): 1/4 = 0.25 -> behind
		const behind = computeMonthlyReadingGoalProgress([
			{ path: '/2026/a', title: 'A', progressPct: 100, visitedAt: bjMs('2026-12-02T10:00:00+08:00') },
		], 4, { nowMs: bjMs('2026-12-25T12:00:00+08:00') })
		expect(behind.paceStatus).toBe('behind')
	})

	it('roundtrips optional monthlyGoal in blog-reader-backup-1 while staying 100% compatible with legacy backups', () => {
		const jsonWithGoal = serializeReaderBackup({
			exportedAt: 1_766_620_000_000,
			fontSize: 'large',
			lineHeight: 'relaxed',
			monthlyGoal: 9,
			bookmarks: [],
			history: [],
			notes: [],
		})
		const parsed = parseReaderBackup(jsonWithGoal)
		expect(parsed.ok).toBe(true)
		if (parsed.ok)
			expect(parsed.data.monthlyGoal).toBe(9)

		// Legacy payload without monthlyGoal remains valid and leaves monthlyGoal undefined
		const legacy = JSON.stringify({
			format: READER_BACKUP_FORMAT,
			fontSize: 'normal',
			bookmarks: [],
			history: [],
		})
		const legacyParsed = parseReaderBackup(legacy)
		expect(legacyParsed.ok).toBe(true)
		if (legacyParsed.ok)
			expect(legacyParsed.data.monthlyGoal).toBeUndefined()
	})
})

describe('archive multi-tag intersection filter (up to 3 tags, AND)', () => {
	it('parses single and comma-separated tags with case-insensitive dedup and 3-tag cap', () => {
		expect(parseArchiveTagList(undefined)).toEqual([])
		expect(parseArchiveTagList('Nuxt')).toEqual(['Nuxt'])
		expect(parseArchiveTagList('Nuxt, Giscus, nuxt, AI, Extra')).toEqual(['Nuxt', 'Giscus', 'AI'])
		expect(serializeArchiveTagList(['Nuxt'])).toBe('Nuxt')
		expect(serializeArchiveTagList(['Nuxt', 'Giscus'])).toBe('Nuxt,Giscus')
		expect(serializeArchiveTagList([])).toBeUndefined()
		expect(hasArchiveTagSelected(['Nuxt', 'Giscus'], 'giscus')).toBe(true)
	})

	it('toggles up to 3 tags, signals limitReached on 4th, and filters articles by strict AND intersection', () => {
		expect(MAX_ARCHIVE_SELECTED_TAGS).toBe(3)
		const s1 = toggleArchiveTagSelection([], 'Nuxt')
		expect(s1).toEqual({ tags: ['Nuxt'], limitReached: false })
		const s2 = toggleArchiveTagSelection(s1.tags, 'Giscus')
		expect(s2).toEqual({ tags: ['Nuxt', 'Giscus'], limitReached: false })
		const s3 = toggleArchiveTagSelection(s2.tags, 'GitHub')
		expect(s3).toEqual({ tags: ['Nuxt', 'Giscus', 'GitHub'], limitReached: false })
		const s4 = toggleArchiveTagSelection(s3.tags, 'AI')
		expect(s4).toEqual({ tags: ['Nuxt', 'Giscus', 'GitHub'], limitReached: true })
		const removed = toggleArchiveTagSelection(s3.tags, 'giscus')
		expect(removed).toEqual({ tags: ['Nuxt', 'GitHub'], limitReached: false })

		const articles = [
			{ path: '/a', title: 'A', tags: ['Nuxt', 'Blog'] },
			{ path: '/b', title: 'B', tags: ['Nuxt', 'Giscus', 'GitHub'] },
			{ path: '/c', title: 'C', tags: ['Hermes', '运维'] },
		]
		expect(filterArticlesByTagsIntersection(articles, [])).toHaveLength(3)
		expect(filterArticlesByTagsIntersection(articles, ['nuxt']).map(a => a.path)).toEqual(['/a', '/b'])
		expect(filterArticlesByTagsIntersection(articles, ['Nuxt', 'giscus']).map(a => a.path)).toEqual(['/b'])
		expect(filterArticlesByTagsIntersection(articles, ['Nuxt', '运维'])).toEqual([])
	})
})
