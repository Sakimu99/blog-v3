import { describe, expect, it } from 'vitest'
import {
	clampProgressPct,
	formatReadingProgressLabel,
	MAX_READING_HISTORY,
	normalizeHistoryPath,
	READING_HISTORY_STORAGE_KEY,
	readReadingHistory,
	recordReadingHistory,
	sanitizeReadingHistoryList,
	tryReadReadingHistory,
	writeReadingHistory,
} from '~~/shared/utils/reading-history'

function createMemoryStorage() {
	const map = new Map<string, string>()
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, val: string) => {
			map.set(key, val)
		},
	}
}

describe('reading-history pure engine', () => {
	it('validates same-origin relative paths without stateful /g regex bypass', () => {
		expect(normalizeHistoryPath('/2026/10005-blog-giscus-comment')).toBe('/2026/10005-blog-giscus-comment')
		expect(normalizeHistoryPath(' /2026/10001-hello-world/ ')).toBe('/2026/10001-hello-world')

		// Consecutive whitespace-in-path checks guard against /g lastIndex bugs
		expect(normalizeHistoryPath('/bad path with spaces')).toBeNull()
		expect(normalizeHistoryPath('/a b')).toBeNull()
		expect(normalizeHistoryPath('https://evil.example/post')).toBeNull()
		expect(normalizeHistoryPath('javascript:alert(1)')).toBeNull()
		expect(normalizeHistoryPath('//evil.example/post')).toBeNull()
		expect(normalizeHistoryPath('/2026/../secret')).toBeNull()
		expect(normalizeHistoryPath('/2026/post?x=1')).toBeNull()
		expect(normalizeHistoryPath('/2026/post#top')).toBeNull()
		expect(normalizeHistoryPath('/2026/bad\u0000path')).toBeNull()
	})

	it('clamps progress percentages, formats labels, and handles restricted/corrupt storage gracefully', () => {
		expect(clampProgressPct(-20)).toBe(0)
		expect(clampProgressPct(42.6)).toBe(43)
		expect(clampProgressPct(180)).toBe(100)
		expect(clampProgressPct(Number.NaN)).toBe(0)

		expect(formatReadingProgressLabel(0)).toBe('刚刚看过')
		expect(formatReadingProgressLabel(45)).toBe('已读 45%')
		expect(formatReadingProgressLabel(95)).toBe('已读完')
		expect(formatReadingProgressLabel(100)).toBe('已读完')

		const throwingStorage = {
			getItem: () => {
				throw new Error('SecurityError')
			},
			setItem: () => {
				throw new Error('QuotaExceededError')
			},
		}
		expect(tryReadReadingHistory(null)).toEqual({ ok: false, entries: [] })
		expect(tryReadReadingHistory(throwingStorage)).toEqual({ ok: false, entries: [] })
		expect(readReadingHistory(throwingStorage)).toEqual([])
		expect(writeReadingHistory([], throwingStorage)).toBe(false)
		expect(readReadingHistory({ getItem: () => '{broken' })).toEqual([])
	})

	it('records, preserves progress on revisit, deduplicates, and enforces 20-item cap', () => {
		const storage = createMemoryStorage()
		let list = recordReadingHistory([], {
			path: '/2026/10005-blog-giscus-comment',
			title: 'Giscus 评论系统',
			progressPct: 48,
			visitedAt: 1000,
		})
		// Revisit at top (0%) preserves previous 48% progress while bumping visitedAt
		list = recordReadingHistory(list, {
			path: '/2026/10005-blog-giscus-comment',
			title: 'Giscus 评论系统',
			progressPct: 0,
			visitedAt: 2000,
		})
		expect(list).toHaveLength(1)
		expect(list[0]!.progressPct).toBe(48)
		expect(list[0]!.visitedAt).toBe(2000)

		expect(writeReadingHistory(list, storage)).toBe(true)
		expect(storage.getItem(READING_HISTORY_STORAGE_KEY)).toContain('/2026/10005-blog-giscus-comment')
		expect(readReadingHistory(storage)).toEqual(list)

		const oversized = Array.from({ length: MAX_READING_HISTORY + 8 }, (_, i) => ({
			path: `/2026/post-${i}`,
			title: `Post ${i}`,
			progressPct: 50,
			visitedAt: 5000 + i,
		}))
		const sanitized = sanitizeReadingHistoryList([
			...oversized,
			{ path: '/bad path with spaces', title: 'bad1', progressPct: 90, visitedAt: 99999 },
			{ path: '/a b', title: 'bad2', progressPct: 90, visitedAt: 99999 },
		])
		expect(sanitized).toHaveLength(MAX_READING_HISTORY)
		expect(sanitized[0]!.path).toBe(`/2026/post-${MAX_READING_HISTORY + 7}`)
	})
})
