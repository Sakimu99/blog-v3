import { describe, expect, it } from 'vitest'
import {
	buildReadingListMarkdown,
	filterArchiveByReadingState,
	MAX_READING_LIST_EXPORT,
	READING_LIST_FILENAME,
	resolveArticleReadingMinutes,
} from '~~/app/utils/readingDigest'

describe('readingDigest archive state/duration filtering and Markdown export', () => {
	const articles = [
		{
			path: '/2026/10001-hello-world',
			title: 'Hello World [First] <script>',
			date: '2026-01-05',
			categories: ['随笔'],
			readingTime: { words: 600, minutes: 2 },
		},
		{
			path: '/2026/10003-terminal_better_macos',
			title: 'macOS 终端美化指南',
			date: '2026-02-10',
			categories: ['折腾'],
			readingTime: { words: 2400, minutes: 8 },
		},
		{
			path: '/2026/10004-weixin-hermes-bot',
			title: 'Hermes Bot (深度实战)',
			date: '2026-03-12',
			categories: ['AI'],
			readingTime: { words: 3600 }, // falls back to estimateMinutesFromWords -> 12 min
		},
		{
			path: '/2026/10005-blog-giscus-comment',
			title: '迁移到 Giscus',
			date: '2026-04-01',
			categories: ['博客'],
			readingTime: { words: 1200, minutes: 4 },
		},
	]

	const bookmarkedPaths = new Set(['/2026/10003-terminal_better_macos', '/2026/10005-blog-giscus-comment'])
	const historyEntries = [
		{ path: '/2026/10001-hello-world', title: 'Hello', progressPct: 98, visitedAt: 3000 },
		{ path: '/2026/10003-terminal_better_macos', title: 'macOS', progressPct: 45, visitedAt: 2000 },
		{ path: '/2026/10005-blog-giscus-comment', title: 'Giscus', progressPct: 0, visitedAt: 1000 },
	]

	it('filters accurately by reading state (all/bookmarked/in-progress/completed/unread) and reading duration', () => {
		expect(resolveArticleReadingMinutes(articles[2]!)).toBe(12)

		expect(
			filterArchiveByReadingState(articles, { readingState: 'all', bookmarkedPaths, historyEntries }).map(a => a.path),
		).toHaveLength(4)

		expect(
			filterArchiveByReadingState(articles, { readingState: 'bookmarked', bookmarkedPaths, historyEntries }).map(a => a.path),
		).toEqual(['/2026/10003-terminal_better_macos', '/2026/10005-blog-giscus-comment'])

		expect(
			filterArchiveByReadingState(articles, { readingState: 'completed', bookmarkedPaths, historyEntries }).map(a => a.path),
		).toEqual(['/2026/10001-hello-world'])

		expect(
			filterArchiveByReadingState(articles, { readingState: 'in-progress', bookmarkedPaths, historyEntries }).map(a => a.path),
		).toEqual(['/2026/10003-terminal_better_macos', '/2026/10005-blog-giscus-comment'])

		expect(
			filterArchiveByReadingState(articles, { readingState: 'unread', bookmarkedPaths, historyEntries }).map(a => a.path),
		).toEqual(['/2026/10004-weixin-hermes-bot'])

		// 'noted' state composes with duration filter
		const notesEntries = [
			{ path: '/2026/10003-terminal_better_macos', title: 'macOS', content: '终端笔记', updatedAt: 2000 },
			{ path: '/2026/10005-blog-giscus-comment/', title: 'Giscus', content: '评论笔记', updatedAt: 1000 },
		]
		expect(
			filterArchiveByReadingState(articles, { readingState: 'noted', notesEntries }).map(a => a.path),
		).toEqual(['/2026/10003-terminal_better_macos', '/2026/10005-blog-giscus-comment'])
		expect(
			filterArchiveByReadingState(articles, { readingState: 'noted', duration: 'quick', notesEntries }).map(a => a.path),
		).toEqual(['/2026/10005-blog-giscus-comment'])

		// Duration filters (quick <= 5 min, deep > 5 min) combined with reading state
		expect(
			filterArchiveByReadingState(articles, { duration: 'quick' }).map(a => a.path),
		).toEqual(['/2026/10001-hello-world', '/2026/10005-blog-giscus-comment'])

		expect(
			filterArchiveByReadingState(articles, { duration: 'deep' }).map(a => a.path),
		).toEqual(['/2026/10003-terminal_better_macos', '/2026/10004-weixin-hermes-bot'])

		expect(
			filterArchiveByReadingState(articles, {
				readingState: 'bookmarked',
				duration: 'deep',
				bookmarkedPaths,
				historyEntries,
			}).map(a => a.path),
		).toEqual(['/2026/10003-terminal_better_macos'])
	})

	it('exports escaped Markdown reading lists with safe URLs, empty fallback, and 200-item upper bound', () => {
		const res = buildReadingListMarkdown(articles, {
			siteOrigin: 'https://blog.sakimu.com',
			siteTitle: 'Sakimu <Blog>',
			filterSummary: '状态:全部 · `test`',
			bookmarkedPaths,
			historyEntries,
		})

		expect(res.filename).toBe(READING_LIST_FILENAME)
		expect(res.count).toBe(4)
		expect(res.truncated).toBe(false)
		expect(res.markdown).toContain('# Sakimu &lt;Blog&gt; · 个人阅读清单')
		expect(res.markdown).toContain('[Hello World \\[First\\] \\<script\\>](https://blog.sakimu.com/2026/10001-hello-world)')
		expect(res.markdown).toContain('已读完')
		expect(res.markdown).toContain('已收藏 · 已读 45%')
		expect(res.markdown).not.toContain('<script>')

		// Empty list graceful fallback
		const empty = buildReadingListMarkdown([])
		expect(empty.count).toBe(0)
		expect(empty.markdown).toContain('暂无匹配文章')

		// Upper bound cap (MAX_READING_LIST_EXPORT = 200)
		const huge = Array.from({ length: MAX_READING_LIST_EXPORT + 25 }, (_, i) => ({
			path: `/2026/post-${i}`,
			title: `Post ${i}`,
		}))
		const capped = buildReadingListMarkdown(huge)
		expect(capped.count).toBe(MAX_READING_LIST_EXPORT)
		expect(capped.totalCount).toBe(MAX_READING_LIST_EXPORT + 25)
		expect(capped.truncated).toBe(true)
		expect(capped.markdown).toContain(`已按 ${MAX_READING_LIST_EXPORT} 篇上限截断`)
	})
})
