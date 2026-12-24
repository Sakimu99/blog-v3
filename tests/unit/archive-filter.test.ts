import { describe, expect, it } from 'vitest'
import {
	buildArchiveQueryParams,
	extractArchiveFacets,
	filterArchiveArticles,
	MAX_ARCHIVE_QUERY_LENGTH,
	normalizeArchiveQuery,
	parseArchiveQueryParams,
} from '~~/shared/utils/archive-filter'

const sampleArticles = [
	{
		path: '/2026/10001-hello-world',
		title: 'Hello World',
		description: '博客第一篇正式文章，Nuxt 内容系统起点',
		categories: ['开发'],
		tags: ['HelloWorld', 'Nuxt', 'Blog'],
	},
	{
		path: '/2026/10004-weixin-hermes-bot',
		title: '树莓派部署 Hermes 微信机器人全记录',
		description: 'HomeLab IPv6 运维 Bot 实战',
		categories: ['技术'],
		tags: ['Hermes', 'HomeLab', '运维'],
	},
	{
		path: '/2026/10005-blog-giscus-comment',
		title: '静态博客零后端评论方案：迁移到 Giscus',
		description: '基于 GitHub Discussions 的零后端评论系统',
		categories: ['开发'],
		tags: ['Giscus', 'Nuxt', 'GitHub'],
	},
] as const

describe('archive filter engine', () => {
	it('normalizes queries by stripping control characters, collapsing spaces, and capping length', () => {
		expect(normalizeArchiveQuery('  hello\t\n\x00world  ')).toBe('hello world')
		expect(normalizeArchiveQuery(['  Nuxt  ', 'ignored'])).toBe('Nuxt')
		expect(normalizeArchiveQuery(null)).toBe('')
		expect(normalizeArchiveQuery('a'.repeat(MAX_ARCHIVE_QUERY_LENGTH + 25)).length).toBe(MAX_ARCHIVE_QUERY_LENGTH)
	})

	it('extracts deterministic category and tag facet counts sorted by count desc then locale', () => {
		const facets = extractArchiveFacets(sampleArticles)
		expect(facets.categories).toEqual([
			{ name: '开发', count: 2 },
			{ name: '技术', count: 1 },
		])
		expect(facets.tags[0]).toEqual({ name: 'Nuxt', count: 2 })
		expect(facets.tags.some(t => t.name === 'Giscus' && t.count === 1)).toBe(true)
	})

	it('filters by category, case-insensitive tag, and multi-token keyword search across fields', () => {
		expect(filterArchiveArticles(sampleArticles, { category: '技术' }).map(a => a.path)).toEqual([
			'/2026/10004-weixin-hermes-bot',
		])
		expect(filterArchiveArticles(sampleArticles, { tag: 'nuxt' }).map(a => a.path)).toEqual([
			'/2026/10001-hello-world',
			'/2026/10005-blog-giscus-comment',
		])
		expect(filterArchiveArticles(sampleArticles, { query: 'giscus github' }).map(a => a.path)).toEqual([
			'/2026/10005-blog-giscus-comment',
		])
		expect(filterArchiveArticles(sampleArticles, { category: '开发', tag: 'Nuxt', query: '评论' }).map(a => a.path)).toEqual([
			'/2026/10005-blog-giscus-comment',
		])
		expect(filterArchiveArticles(sampleArticles, { query: 'nonexistent-xyz-token' })).toEqual([])
	})

	it('round-trips archive URL query params cleanly without empty keys', () => {
		const built = buildArchiveQueryParams({ category: ' 开发 ', tag: 'Nuxt', query: '  giscus  ' })
		expect(built).toEqual({ category: '开发', tag: 'Nuxt', q: 'giscus' })
		expect(parseArchiveQueryParams(built)).toEqual({ category: '开发', tag: 'Nuxt', query: 'giscus' })
		expect(buildArchiveQueryParams({ category: '  ', tag: undefined, query: '' })).toEqual({})
	})
})
