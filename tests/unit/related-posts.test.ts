import { describe, expect, it } from 'vitest'
import { computeReadingProgress, normalizePostPath, selectRelatedPosts } from '~~/shared/utils/related-posts'

describe('selectRelatedPosts deterministic ranking & filtering', () => {
	const current = {
		path: '/2026/10005-blog-giscus-comment/',
		categories: ['开发'],
		tags: ['Giscus', 'Nuxt', '博客'],
	}

	const pool = [
		{
			path: '/2026/10005-blog-giscus-comment',
			title: 'Current Post',
			categories: ['开发'],
			tags: ['Giscus', 'Nuxt', '博客'],
			date: '2026-08-02 02:30:00',
		},
		{
			path: '/2026/draft-post',
			title: 'Draft Match',
			categories: ['开发'],
			tags: ['Giscus', 'Nuxt', '博客'],
			date: '2026-08-03 00:00:00',
			draft: true,
		},
		{
			path: '/2026/hidden-post',
			title: 'Hidden Match',
			categories: ['开发'],
			tags: ['Giscus', 'Nuxt', '博客'],
			date: '2026-08-03 00:00:00',
			hidden: true,
		},
		{
			path: '/2026/two-tags',
			title: 'Two Tags Match',
			categories: ['杂谈'],
			tags: ['nuxt', '  博客  ', 'Nuxt'],
			date: '2026-05-01 00:00:00',
		},
		{
			path: '/2026/tag-and-cat',
			title: 'Tag And Category Match',
			categories: ['开发'],
			tags: ['Nuxt'],
			date: '2026-04-24 00:00:00',
		},
		{
			path: '/2026/two-tags/',
			title: 'Duplicate Path Should Be Ignored',
			categories: ['开发'],
			tags: ['Giscus', 'Nuxt', '博客'],
			date: '2026-09-01 00:00:00',
		},
		{
			path: '/2026/newer-unrelated',
			title: 'Newer Unrelated',
			categories: ['技术'],
			tags: ['Linux'],
			date: '2026-08-01 00:00:00',
		},
		{
			path: '/2026/older-unrelated',
			title: 'Older Unrelated',
			categories: ['技术'],
			tags: ['Docker'],
			date: '2026-06-01 00:00:00',
		},
	]

	it('scores shared tags (+3) and categories (+2), breaks ties by recency, and excludes self/hidden/draft/duplicates', () => {
		const results = selectRelatedPosts(current, pool, { limit: 3 })
		expect(results.map(r => r.post.path)).toEqual([
			'/2026/two-tags',
			'/2026/tag-and-cat',
			'/2026/newer-unrelated',
		])
		expect(results[0]?.score).toBe(6)
		expect(results[0]?.sharedTags).toEqual(['nuxt', '博客'])
		expect(results[0]?.sharedCategories).toEqual([])

		expect(results[1]?.score).toBe(5)
		expect(results[1]?.sharedTags).toEqual(['Nuxt'])
		expect(results[1]?.sharedCategories).toEqual(['开发'])

		expect(results[2]?.score).toBe(0)
	})

	it('supports deterministic path tie-breaking, minScore filtering, and invalid date fallback', () => {
		const tiePool = [
			{ path: '/2026/b-post', title: 'B', categories: ['开发'], date: 'invalid-date' },
			{ path: '/2026/a-post', title: 'A', categories: ['开发'], date: 'also-invalid' },
			{ path: '/2026/zero-score', title: 'Zero', categories: ['生活'], date: '2026-12-01 00:00:00' },
		]
		const results = selectRelatedPosts(current, tiePool, { limit: 3, minScore: 1 })
		expect(results.map(r => r.post.path)).toEqual(['/2026/a-post', '/2026/b-post'])
		expect(selectRelatedPosts(current, tiePool, { limit: 0 })).toEqual([])
		expect(normalizePostPath(' /2026/foo/// ')).toBe('/2026/foo')
		expect(normalizePostPath('/')).toBe('/')
	})
})

describe('computeReadingProgress', () => {
	it('clamps scroll progress strictly within [0, 1] and handles non-scrollable/invalid inputs', () => {
		expect(computeReadingProgress(0, 2000, 1000)).toBe(0)
		expect(computeReadingProgress(500, 2000, 1000)).toBe(0.5)
		expect(computeReadingProgress(1200, 2000, 1000)).toBe(1)
		expect(computeReadingProgress(-50, 2000, 1000)).toBe(0)
		expect(computeReadingProgress(100, 800, 900)).toBe(0)
		expect(computeReadingProgress(Number.NaN, 2000, 1000)).toBe(0)
	})
})
