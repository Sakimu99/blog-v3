import type { FeedEntry, FeedGroup } from '~/types/feed'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flattenOpmlGroups, mapOpmlEntry, safeIsoDate, safeRfc822 } from '~~/server/utils/opml'
import { aggregatePostStats } from '~~/server/utils/stats'

const siteUrl = 'https://blog.sakimu.com/'
const fallbackIso = '2026-08-02T00:00:00.000Z'

afterEach(() => {
	vi.unstubAllGlobals()
	vi.resetModules()
})

describe('/api/stats aggregation & filtering', () => {
	it('filters stats.get.ts strictly to posts/% so non-post pages like /link are excluded', () => {
		const source = readFileSync('server/api/stats.get.ts', 'utf8')
		expect(source).toContain(`.where('stem', 'LIKE', 'posts/%')`)
		expect(source).toContain(`.where('hidden', '=', false)`)
		expect(source).toContain(`.where('draft', '=', false)`)
	})

	it('aggregates post counts, word counts, annual buckets, nested categories, deduplicated tags, and handles malformed dates', () => {
		const warnings: string[] = []
		const stats = aggregatePostStats([
			{
				path: '/2026/a',
				date: '2026-05-01 10:00:00',
				categories: ['技术', '前端'],
				tags: ['Nuxt', 'Vue'],
				readingTime: { words: 1000 },
			},
			{
				path: '/2026/b',
				date: '2026-06-01 12:00:00',
				categories: ['技术', '前端'],
				tags: ['Vue', 'TypeScript'],
				readingTime: { words: 500 },
			},
			{
				path: '/2026/bad-date',
				date: 'not-a-date',
				categories: ['随笔'],
				tags: ['Nuxt'],
				readingTime: { words: 200 },
			},
		], msg => warnings.push(msg))

		expect(stats.total).toEqual({ posts: 3, words: 1700 })
		expect(stats.annual).toEqual({ 2026: { posts: 2, words: 1500 } })
		expect(stats.categories).toEqual([
			{ name: '技术', posts: 2, children: [{ name: '前端', posts: 2 }] },
			{ name: '随笔', posts: 1 },
		])
		expect(stats.tags).toEqual(['Nuxt', 'Vue', 'TypeScript'])
		expect(warnings).toHaveLength(1)
		expect(warnings[0]).toContain('/2026/bad-date')
	})

	it('sanitizes negative/NaN word counts and trims/skips blank categories and tags', () => {
		const stats = aggregatePostStats([
			{
				path: '/2026/weird',
				date: '2026-07-01 10:00:00',
				categories: ['  技术  ', '   ', '前端'],
				tags: ['  Nuxt ', '', '   ', 'Nuxt'],
				readingTime: { words: Number.NaN },
			},
			{
				path: '/2026/neg',
				date: '2026-07-02 10:00:00',
				categories: ['技术'],
				tags: ['Vue'],
				readingTime: { words: -50 },
			},
		], () => {})

		expect(stats.total).toEqual({ posts: 2, words: 0 })
		expect(stats.annual).toEqual({ 2026: { posts: 2, words: 0 } })
		expect(stats.categories).toEqual([{ name: '技术', posts: 2, children: [{ name: '前端', posts: 1 }] }])
		expect(stats.tags).toEqual(['Nuxt', 'Vue'])
	})
})

describe('zhilu.opml date fallback & URL filtering', () => {
	it('falls back safely to buildTime on empty or malformed dates', () => {
		expect(safeIsoDate('2026-05-01', fallbackIso)).toBe('2026-04-30T16:00:00.000Z')
		expect(safeIsoDate('', fallbackIso)).toBe(fallbackIso)
		expect(safeIsoDate('invalid-date', fallbackIso)).toBe(fallbackIso)

		expect(safeRfc822('2026-05-01', fallbackIso)).toBe('Thu, 30 Apr 2026 16:00:00 GMT')
		expect(safeRfc822('not-a-date', fallbackIso)).toBe('Sun, 02 Aug 2026 00:00:00 GMT')
	})

	it('drops unsafe/missing feed URLs and maps valid friend entries cleanly', () => {
		const validEntry: FeedEntry = {
			author: 'Tester',
			title: 'Test Blog',
			desc: 'desc',
			link: 'https://example.com/',
			feed: 'https://example.com/atom.xml',
			icon: 'https://example.com/favicon.ico',
			avatar: 'https://example.com/a.png',
			archs: ['Nuxt'],
			date: 'bad-date',
		}
		const badFeed: FeedEntry = { ...validEntry, feed: 'javascript:alert(1)' }
		const noFeed: FeedEntry = { ...validEntry, feed: undefined }
		const groups: FeedGroup[] = [{ name: 'g', desc: 'd', entries: [validEntry, badFeed, noFeed] }]

		expect(mapOpmlEntry(badFeed, siteUrl, fallbackIso)).toBeNull()
		expect(flattenOpmlGroups(groups, siteUrl, fallbackIso)).toEqual([
			{
				$text: 'Test Blog',
				$type: 'rss',
				$xmlUrl: 'https://example.com/atom.xml',
				$created: fallbackIso,
				$description: 'desc',
				$htmlUrl: 'https://example.com/',
			},
		])
	})
})

describe('server security-headers middleware', () => {
	it('sets all 6 security headers matching Worker and public/_headers', async () => {
		const recorded = new Map<string, string>()
		vi.stubGlobal('defineEventHandler', (fn: (event: unknown) => void) => fn)
		vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string) => {
			recorded.set(name, value)
		})

		const { default: handler } = await import('~~/server/middleware/security-headers')
		handler({} as never)

		expect(Object.fromEntries(recorded)).toEqual({
			'X-Content-Type-Options': 'nosniff',
			'Referrer-Policy': 'strict-origin-when-cross-origin',
			'X-Frame-Options': 'DENY',
			'Permissions-Policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
			'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
			'X-Permitted-Cross-Domain-Policies': 'none',
		})

		for (const noIndexPath of ['/api/stats', '/api/search.json', '/preview', '/preview/draft', '/404.html']) {
			recorded.clear()
			handler({ path: noIndexPath } as never)
			expect(recorded.get('X-Robots-Tag'), noIndexPath).toBe('noindex, nofollow')
		}

		recorded.clear()
		handler({ path: '/' } as never)
		expect(recorded.has('X-Robots-Tag')).toBe(false)
	})
})
