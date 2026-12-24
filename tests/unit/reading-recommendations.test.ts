import { describe, expect, it } from 'vitest'
import {
	buildNextReadingQueue,
	extractArchiveYearFacets,
	filterArticlesByYear,
	normalizeArchiveYearParam,
} from '../../app/utils/readingRecommendations'

const sampleArticles = [
	{
		path: '/2026/post-in-progress-old',
		title: '继续阅读-较早',
		date: '2026-01-10',
		tags: ['Nuxt', 'Perf'],
		readingTime: { minutes: 8 },
	},
	{
		path: '/2026/post-in-progress-new',
		title: '继续阅读-最新',
		date: '2026-02-15',
		tags: ['AI', 'DevOps'],
		readingTime: { minutes: 6 },
	},
	{
		path: '/2026/post-bookmarked',
		title: '收藏待读',
		date: '2026-03-01',
		tags: ['Cloudflare'],
		readingTime: { minutes: 5 },
	},
	{
		path: '/2026/post-finished-bookmarked',
		title: '已读完收藏',
		date: '2026-03-10',
		tags: ['AI', 'Nuxt'],
		readingTime: { minutes: 4 },
	},
	{
		path: '/2025/post-tag-high',
		title: '高亲和未读',
		date: '2025-11-20',
		tags: ['AI', 'Nuxt'],
		readingTime: { minutes: 7 },
	},
	{
		path: '/2025/post-tag-low',
		title: '低亲和未读',
		date: '2025-12-05',
		tags: ['Cloudflare'],
		readingTime: { minutes: 3 },
	},
	{
		path: '/2024/post-unrelated',
		title: '无关未读',
		date: '2024-06-01',
		tags: ['Photography'],
		readingTime: { minutes: 2 },
	},
] as const

describe('readingRecommendations & archive year cross-filter', () => {
	it('normalizes year params, extracts descending year facets, and filters articles by year cleanly', () => {
		expect(normalizeArchiveYearParam('2026')).toBe('2026')
		expect(normalizeArchiveYearParam(['2025', '2024'])).toBe('2025')
		expect(normalizeArchiveYearParam('abcd')).toBeUndefined()
		expect(normalizeArchiveYearParam('1800')).toBeUndefined()

		expect(extractArchiveYearFacets(sampleArticles)).toEqual([
			{ year: '2026', count: 4 },
			{ year: '2025', count: 2 },
			{ year: '2024', count: 1 },
		])

		expect(filterArticlesByYear(sampleArticles, '2025').map(a => a.path)).toEqual([
			'/2025/post-tag-high',
			'/2025/post-tag-low',
		])
		expect(filterArticlesByYear(sampleArticles, 'invalid')).toHaveLength(sampleArticles.length)
	})

	it('returns empty queue on empty articles or zero reading signals', () => {
		expect(buildNextReadingQueue([])).toEqual([])
		expect(buildNextReadingQueue(sampleArticles, {})).toEqual([])
	})

	it('prioritizes in-progress (5-94% recent-first) -> bookmarked unfinished -> tag-affinity unread with dedup & limit', () => {
		const queue = buildNextReadingQueue(sampleArticles, {
			readingHistory: [
				{ path: '/2026/post-in-progress-old', title: 'Old', progressPct: 60, visitedAt: 100 },
				{ path: '/2026/post-in-progress-new', title: 'New', progressPct: 35, visitedAt: 300 },
				{ path: '/2026/post-finished-bookmarked', title: 'Done', progressPct: 98, visitedAt: 500 },
			],
			bookmarks: [
				{ path: '/2026/post-in-progress-new', title: 'Dup', savedAt: 400 }, // already picked in Tier 1 -> deduped
				{ path: '/2026/post-bookmarked', title: 'BM', savedAt: 250 },
				{ path: '/2026/post-finished-bookmarked', title: 'DoneBM', savedAt: 500 }, // >= 95% finished -> skipped
			],
			notesEntries: [
				{ path: '/2026/post-finished-bookmarked', title: 'Note', content: 'AI & Nuxt notes', updatedAt: 600 },
			],
			limit: 5,
		})

		expect(queue.map(item => [item.path, item.reasonCode])).toEqual([
			['/2026/post-in-progress-new', 'continue'],
			['/2026/post-in-progress-old', 'continue'],
			['/2026/post-bookmarked', 'bookmarked'],
			['/2025/post-tag-high', 'tag-affinity'],
			['/2025/post-tag-low', 'tag-affinity'],
		])
		expect(queue[0]!.reasonLabel).toBe('继续阅读 · 35%')
		expect(queue[2]!.reasonLabel).toBe('已收藏待读')
		expect(queue[3]!.reasonLabel).toContain('关联标签')

		// Strict cap limit=2
		const capped = buildNextReadingQueue(sampleArticles, {
			readingHistory: [
				{ path: '/2026/post-in-progress-old', title: 'Old', progressPct: 60, visitedAt: 100 },
				{ path: '/2026/post-in-progress-new', title: 'New', progressPct: 35, visitedAt: 300 },
			],
			bookmarks: [{ path: '/2026/post-bookmarked', title: 'BM', savedAt: 250 }],
			limit: 2,
		})
		expect(capped).toHaveLength(2)
		expect(new Set(capped.map(i => i.path)).size).toBe(2)
	})
})
