import { describe, expect, it } from 'vitest'
import {
	buildArticleOutlineMarkdown,
	escapeOutlineMarkdownText,
	flattenArticleHeadings,
	MIN_OUTLINE_HEADINGS,
} from '../../app/utils/articleOutline'
import {
	buildTagExplorerRows,
	MAX_TAG_QUERY_CHARS,
	normalizeTagExplorerQuery,
	normalizeTagExplorerSort,
	TAG_EXPLORER_SORT_OPTIONS,
} from '../../app/utils/tagExplorer'

describe('tagExplorer', () => {
	const sampleArticles = [
		{
			path: '/2026/a1',
			title: 'Cloudflare Edge Tuning',
			date: '2026-03-10',
			tags: ['Cloudflare', '性能优化', 'Cloudflare'],
			readingTime: { minutes: 8 },
		},
		{
			path: '/2026/a2',
			title: 'Nuxt Static Prerender',
			date: '2026-06-20',
			tags: ['Nuxt', '性能优化'],
			readingTime: { minutes: 12 },
		},
		{
			path: '/2026/a3',
			title: 'macOS Terminal Setup',
			date: '2026-12-24',
			tags: ['macOS'],
			readingTime: { minutes: 25 },
		},
	]

	it('handles empty article lists safely with zero counts and zero NaN', () => {
		const empty = buildTagExplorerRows([])
		expect(empty).toEqual({
			totalTags: 0,
			matchedTags: 0,
			totalTaggedArticles: 0,
			rows: [],
		})
		expect(TAG_EXPLORER_SORT_OPTIONS.map(o => o.id)).toEqual(['count', 'recent', 'duration'])
		expect(normalizeTagExplorerSort('invalid')).toBe('count')
		expect(normalizeTagExplorerQuery(`  ${'x'.repeat(MAX_TAG_QUERY_CHARS + 20)}  `).length).toBe(MAX_TAG_QUERY_CHARS)
	})

	it('aggregates tag counts, deduplicates per-article tags, computes reading coverage %, and sorts by count / recent / duration', () => {
		const history = [
			{ path: '/2026/a1', title: 'Cloudflare Edge Tuning', progressPct: 100, visitedAt: 2000 },
		]
		const bookmarks = [
			{ path: '/2026/a1', title: 'Cloudflare Edge Tuning', savedAt: 2000 },
		]

		const byCount = buildTagExplorerRows(sampleArticles, {
			sortBy: 'count',
			readingHistory: history,
			bookmarks,
		})
		expect(byCount.totalTags).toBe(4)
		expect(byCount.matchedTags).toBe(4)
		expect(byCount.totalTaggedArticles).toBe(3)
		// '性能优化' has 2 articles (20 min total), 1 read -> 50% coverage
		expect(byCount.rows[0]?.tag).toBe('性能优化')
		expect(byCount.rows[0]?.articleCount).toBe(2)
		expect(byCount.rows[0]?.totalReadingMinutes).toBe(20)
		expect(byCount.rows[0]?.readCount).toBe(1)
		expect(byCount.rows[0]?.completedCount).toBe(1)
		expect(byCount.rows[0]?.bookmarkedCount).toBe(1)
		expect(byCount.rows[0]?.coveragePct).toBe(50)
		expect(byCount.rows[0]?.archiveHref).toBe(`/archive?tag=${encodeURIComponent('性能优化')}`)

		// 'Cloudflare' deduplicated within a1 -> 1 article, 1 read -> 100% coverage
		const cfRow = byCount.rows.find(r => r.tag === 'Cloudflare')
		expect(cfRow?.articleCount).toBe(1)
		expect(cfRow?.coveragePct).toBe(100)

		const byRecent = buildTagExplorerRows(sampleArticles, { sortBy: 'recent' })
		expect(byRecent.rows[0]?.tag).toBe('macOS')
		expect(byRecent.rows[0]?.latestDate).toBe('2026-12-24')

		const byDuration = buildTagExplorerRows(sampleArticles, { sortBy: 'duration' })
		expect(byDuration.rows[0]?.tag).toBe('macOS')
		expect(byDuration.rows[0]?.totalReadingMinutes).toBe(25)

		// Case-insensitive keyword query
		const filtered = buildTagExplorerRows(sampleArticles, { query: '  cloudflare ' })
		expect(filtered.totalTags).toBe(4)
		expect(filtered.matchedTags).toBe(1)
		expect(filtered.rows[0]?.tag).toBe('Cloudflare')
	})
})

describe('articleOutline', () => {
	it('flattens h2/h3 headings, escapes Markdown/HTML characters, and returns empty string when headings are absent', () => {
		expect(MIN_OUTLINE_HEADINGS).toBe(2)
		expect(buildArticleOutlineMarkdown('Empty', 'https://blog.sakimu.com/empty', [])).toBe('')
		expect(escapeOutlineMarkdownText('A [B] <script>`x`')).toBe('A \\[B\\] &lt;script&gt;\\`x\\`')

		const headings = [
			{
				id: 'intro',
				text: '背景与 [目标]',
				depth: 2,
				children: [
					{
						id: 'sub-1',
						text: '子节 <A>',
						depth: 3,
						children: [
							{ id: 'deep-h4', text: '应忽略的 H4', depth: 4 },
						],
					},
				],
			},
			{
				id: 'summary',
				text: '总结与实践',
				depth: 2,
			},
		]

		const flat = flattenArticleHeadings(headings)
		expect(flat).toEqual([
			{ id: 'intro', text: '背景与 [目标]', depth: 2 },
			{ id: 'sub-1', text: '子节 <A>', depth: 3 },
			{ id: 'summary', text: '总结与实践', depth: 2 },
		])

		const md = buildArticleOutlineMarkdown('测试文章 `V3`', 'https://blog.sakimu.com/2026/demo#old', headings)
		expect(md).toContain('# 测试文章 \\`V3\\`')
		expect(md).toContain('> 原文链接：https://blog.sakimu.com/2026/demo')
		expect(md).toContain('- [ ] [背景与 \\[目标\\]](https://blog.sakimu.com/2026/demo#intro)')
		expect(md).toContain('  - [ ] [子节 &lt;A&gt;](https://blog.sakimu.com/2026/demo#sub-1)')
		expect(md).toContain('- [ ] [总结与实践](https://blog.sakimu.com/2026/demo#summary)')
		expect(md).not.toContain('应忽略的 H4')
	})
})
