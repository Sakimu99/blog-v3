import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildJsonFeed, jsonFeedVersion } from '~~/server/utils/json-feed'

describe('json Feed 1.1 builder & route contract', () => {
	it('builds a spec-compliant JSON Feed 1.1 document with safe URLs, share images, escaped HTML, and deduped tags', () => {
		const invalidDates: string[] = []
		const feed = buildJsonFeed([
			{
				path: '/2026/10005-blog-giscus-comment',
				title: '<Giscus> 评论迁移',
				description: '说明 </p><script>alert(1)</script>',
				image: 'assets/cover/cover-blog-giscus-comment.png',
				date: '2026-08-02 02:30:00',
				updated: '2026-08-02 03:00:00',
				categories: ['开发', '未分类'],
				tags: ['Nuxt', '开发', '  Giscus  ', ''],
			},
			{
				path: 'javascript:alert(1)',
				title: 'Unsafe Path & Bad Date',
				image: 'data:text/html,<script>x</script>',
				date: 'not-a-date',
				author: 'Guest Author',
			},
		], {
			buildTime: '2026-12-24T00:00:00.000Z',
			onInvalidDate: raw => invalidDates.push(raw),
		})

		expect(feed.version).toBe(jsonFeedVersion)
		expect(feed.title).toBe('Sakimu')
		expect(feed.home_page_url).toBe('https://blog.sakimu.com/')
		expect(feed.feed_url).toBe('https://blog.sakimu.com/feed.json')
		expect(feed.language).toBe('zh-CN')
		expect(feed.authors).toHaveLength(1)
		expect(feed.items).toHaveLength(2)

		const first = feed.items[0]!
		expect(first.id).toBe('https://blog.sakimu.com/2026/10005-blog-giscus-comment')
		expect(first.url).toBe('https://blog.sakimu.com/2026/10005-blog-giscus-comment')
		expect(first.image).toBe('https://blog.sakimu.com/assets/share/cover-blog-giscus-comment.jpg')
		expect(first.content_html).toContain('https://blog.sakimu.com/assets/share/cover-blog-giscus-comment.jpg')
		expect(first.content_html).not.toContain('/assets/cover/')
		expect(first.content_html).not.toContain('<script>')
		expect(first.date_published).toBe('2026-08-01T18:30:00.000Z')
		expect(first.date_modified).toBe('2026-08-01T19:00:00.000Z')
		expect(first.tags).toEqual(['开发', 'Nuxt', 'Giscus'])

		const second = feed.items[1]!
		expect(second.id).toBe('https://blog.sakimu.com/')
		expect(second.image).toBeUndefined()
		expect(second.date_published).toBeUndefined()
		expect(second.date_modified).toBe('2026-12-24T00:00:00.000Z')
		expect(second.authors).toEqual([{ name: 'Guest Author' }])
		expect(invalidDates).toEqual(['not-a-date'])
	})

	it('filters feed.json.get.ts strictly to published posts and emits application/feed+json Content-Type', () => {
		const source = readFileSync('server/routes/feed.json.get.ts', 'utf8')
		expect(source).toContain(`.where('stem', 'LIKE', 'posts/%')`)
		expect(source).toContain(`.where('hidden', '=', false)`)
		expect(source).toContain(`.where('draft', '=', false)`)
		expect(source).toContain(`application/feed+json; charset=utf-8`)
	})
})
