import { describe, expect, it } from 'vitest'
import {
	computeArchiveInsights,
	estimateRemainingMinutes,
	formatRemainingReadingLabel,
} from '../../app/utils/archiveInsights'

describe('estimateRemainingMinutes & formatRemainingReadingLabel', () => {
	it('handles zero, invalid, clamping, and completion threshold (>= 98%) cleanly', () => {
		expect(estimateRemainingMinutes(0, 50)).toBe(0)
		expect(estimateRemainingMinutes(-5, 20)).toBe(0)
		expect(estimateRemainingMinutes(Number.NaN, 20)).toBe(0)
		expect(formatRemainingReadingLabel(0, 10)).toBe('')

		expect(estimateRemainingMinutes(10, 0)).toBe(10)
		expect(estimateRemainingMinutes(10, -25)).toBe(10)
		expect(estimateRemainingMinutes(10, 45)).toBe(6)
		expect(estimateRemainingMinutes(10, 97)).toBe(1)
		expect(estimateRemainingMinutes(10, 98)).toBe(0)
		expect(estimateRemainingMinutes(10, 120)).toBe(0)

		expect(formatRemainingReadingLabel(10, 50)).toBe('剩余约 5 分钟')
		expect(formatRemainingReadingLabel(10, 98)).toBe('已读完')
	})
})

describe('computeArchiveInsights', () => {
	it('is zero-denominator safe on empty article lists', () => {
		const res = computeArchiveInsights([], {
			bookmarks: [{ path: '/2026/a', title: 'A', savedAt: 1 }],
			readingHistory: [{ path: '/2026/a', title: 'A', progressPct: 100, updatedAt: 1 }],
			notesEntries: [{ path: '/2026/a', title: 'A', content: 'note', updatedAt: 1 }],
		})
		expect(res.totalArticles).toBe(0)
		expect(res.totalMinutes).toBe(0)
		expect(res.avgMinutes).toBe(0)
		expect(res.completionPct).toBe(0)
		expect(res.readMinutes).toBe(0)
		expect(res.remainingMinutes).toBe(0)
		expect(res.years).toEqual([])
		expect(res.topTags).toEqual([])
	})

	it('computes yearly publishing cadence, personal reading progress, bookmarks/notes, and Top-5 tags accurately', () => {
		const articles = [
			{
				path: '/2026/post-1',
				title: 'Post 1',
				date: '2026-12-20',
				tags: ['Nuxt', 'AI', 'Nuxt'], // duplicate tag in same article deduplicated
				readingTime: { minutes: 10 },
			},
			{
				path: '/2026/post-2',
				title: 'Post 2',
				date: '2026-10-05',
				tags: ['Nuxt', 'DevOps', 'Cloudflare'],
				readingTime: { minutes: 6 },
			},
			{
				path: '/2025/post-3',
				title: 'Post 3',
				date: '2025-08-01',
				tags: ['AI', 'Security', 'Perf', 'ExtraTag'],
				readingTime: { minutes: 4 },
			},
			{
				path: '/misc/post-4',
				title: 'Undated',
				tags: ['Nuxt'],
				readingTime: { words: 600 }, // fallback estimate
			},
		]

		const res = computeArchiveInsights(articles, {
			bookmarks: [
				{ path: '/2026/post-1', title: 'Post 1', savedAt: 10 },
				{ path: '/2025/post-3/', title: 'Post 3', savedAt: 20 },
			],
			readingHistory: [
				{ path: '/2026/post-1', title: 'Post 1', progressPct: 96, updatedAt: 10 }, // finished (>= 95)
				{ path: '/2026/post-2', title: 'Post 2', progressPct: 50, updatedAt: 20 }, // reading (3m read)
			],
			notesEntries: [
				{ path: '/2026/post-1', title: 'Post 1', content: '核心要点', updatedAt: 10 },
				{ path: '/2026/post-2', title: 'Post 2', content: '   ', updatedAt: 20 }, // whitespace-only ignored
			],
		})

		expect(res.totalArticles).toBe(4)
		expect(res.finishedCount).toBe(1)
		expect(res.readingCount).toBe(1)
		expect(res.unreadCount).toBe(2)
		expect(res.finishedCount + res.readingCount + res.unreadCount).toBe(res.totalArticles)
		expect(res.completionPct).toBe(25)
		expect(res.bookmarkedCount).toBe(2)
		expect(res.notedCount).toBe(1)

		// Read minutes: 10 (finished) + 3 (50% of 6) = 13; remaining = total - 13
		expect(res.readMinutes).toBe(13)
		expect(res.remainingMinutes).toBe(res.totalMinutes - 13)
		expect(res.avgMinutes).toBe(Number((res.totalMinutes / 4).toFixed(1)))

		// Yearly buckets: 2026 (2) -> 2025 (1) -> 未标注 (1)
		expect(res.years.map(y => y.year)).toEqual(['2026', '2025', '未标注'])
		expect(res.years[0]).toMatchObject({ year: '2026', count: 2, minutes: 16, sharePct: 50, barPct: 100 })
		expect(res.years[1]).toMatchObject({ year: '2025', count: 1, minutes: 4, sharePct: 25 })

		// Top-5 tags capped at 5, Nuxt (3) > AI (2)
		expect(res.topTags).toHaveLength(5)
		expect(res.topTags[0]).toMatchObject({ tag: 'Nuxt', count: 3, sharePct: 75, barPct: 100 })
		expect(res.topTags[1]).toMatchObject({ tag: 'AI', count: 2, sharePct: 50 })
	})
})
