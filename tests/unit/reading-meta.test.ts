import { describe, expect, it } from 'vitest'
import {
	buildHeadingPermalink,
	estimateMinutesFromWords,
	estimateReadingMeta,
	selectAdjacentPosts,
} from '~~/shared/utils/reading-meta'

describe('selectAdjacentPosts deterministic prev/next navigation', () => {
	const pool = [
		{ path: '/link', stem: 'link', title: 'Friend Links', date: '2026-09-01 00:00:00' },
		{ path: '/2026/draft-post', stem: 'posts/2026/draft', title: 'Draft', date: '2026-08-10 00:00:00', draft: true },
		{ path: '/2026/hidden-post', stem: 'posts/2026/hidden', title: 'Hidden', date: '2026-08-09 00:00:00', hidden: true },
		{ path: '/2026/post-newest', stem: 'posts/2026/3', title: 'Newest', date: '2026-08-02 02:30:00' },
		{ path: '/2026/post-tie-b', stem: 'posts/2026/2b', title: 'Tie B', date: '2026-06-01 10:00:00' },
		{ path: '/2026/post-tie-a', stem: 'posts/2026/2a', title: 'Tie A', date: '2026-06-01 10:00:00' },
		{ path: '/2026/post-oldest', stem: 'posts/2026/1', title: 'Oldest', date: '2026-04-24 00:00:00' },
		{ path: '/2026/post-oldest/', stem: 'posts/2026/1-dup', title: 'Dup', date: '2026-09-01 00:00:00' },
	]

	it('returns newer/older accurately for first, middle (tie-broken by path), last, and unknown posts', () => {
		const newest = selectAdjacentPosts('/2026/post-newest/', pool)
		expect(newest.newer).toBeNull()
		expect(newest.older?.path).toBe('/2026/post-tie-a')

		const tieA = selectAdjacentPosts('/2026/post-tie-a', pool)
		expect(tieA.newer?.path).toBe('/2026/post-newest')
		expect(tieA.older?.path).toBe('/2026/post-tie-b')

		const tieB = selectAdjacentPosts('/2026/post-tie-b', pool)
		expect(tieB.newer?.path).toBe('/2026/post-tie-a')
		expect(tieB.older?.path).toBe('/2026/post-oldest')

		const oldest = selectAdjacentPosts('/2026/post-oldest', pool)
		expect(oldest.newer?.path).toBe('/2026/post-tie-b')
		expect(oldest.older).toBeNull()

		// Non-post, draft, hidden, or unknown paths return null/null
		expect(selectAdjacentPosts('/link', pool)).toEqual({ newer: null, older: null })
		expect(selectAdjacentPosts('/2026/draft-post', pool)).toEqual({ newer: null, older: null })
		expect(selectAdjacentPosts('/2026/nonexistent', pool)).toEqual({ newer: null, older: null })
	})
})

describe('mixed CJK + English reading-time estimator', () => {
	it('counts CJK characters and English words cleanly and computes reading minutes', () => {
		expect(estimateReadingMeta('')).toEqual({
			words: 0,
			cjkChars: 0,
			latinWords: 0,
			minutes: 0,
			label: '不足 1 分钟',
		})

		const mixed = estimateReadingMeta('使用 [Nuxt 4](https://nuxt.com) 搭建 <strong>个人博客</strong>，支持 TypeScript 与 KaTeX。')
		expect(mixed.cjkChars).toBe(11)
		expect(mixed.latinWords).toBe(4)
		expect(mixed.words).toBe(15)
		expect(mixed.minutes).toBe(1)
		expect(mixed.label).toBe('约 1 分钟')

		const longCjk = estimateReadingMeta('字'.repeat(960))
		expect(longCjk.minutes).toBe(3)
		expect(longCjk.label).toBe('约 3 分钟')

		expect(estimateMinutesFromWords(0)).toBe(0)
		expect(estimateMinutesFromWords(undefined)).toBe(0)
		expect(estimateMinutesFromWords(150)).toBe(1)
		expect(estimateMinutesFromWords(901)).toBe(4)
	})
})

describe('buildHeadingPermalink', () => {
	it('constructs safe canonical hash URLs and rejects invalid origins or control-char ids', () => {
		expect(buildHeadingPermalink('https://blog.sakimu.com', '/2026/10005-blog-giscus-comment', 'setup-guide'))
			.toBe('https://blog.sakimu.com/2026/10005-blog-giscus-comment#setup-guide')
		expect(buildHeadingPermalink('https://blog.sakimu.com', '/2026/post?foo=1', '安装步骤'))
			.toBe('https://blog.sakimu.com/2026/post#%E5%AE%89%E8%A3%85%E6%AD%A5%E9%AA%A4')
		expect(buildHeadingPermalink('https://blog.sakimu.com', '/2026/post', '')).toBe('')
		expect(buildHeadingPermalink('https://blog.sakimu.com', '/2026/post', 'bad\nid')).toBe('')
		expect(buildHeadingPermalink('javascript:alert(1)', '/2026/post', 'sec')).toBe('')
	})
})
