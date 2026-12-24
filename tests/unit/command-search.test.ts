import { describe, expect, it } from 'vitest'
import { buildPublicSearchIndex } from '~~/server/utils/search-index'
import {
	isEditableKeyboardTarget,
	MAX_COMMAND_QUERY_LENGTH,
	MAX_COMMAND_TOKENS,
	normalizeCommandQuery,
	searchCommandEntries,
	splitHighlightSegments,
	tokenizeCommandQuery,
} from '~~/shared/utils/command-search'

const sampleEntries = [
	{
		path: '/2026/10005-blog-giscus-comment',
		title: 'Giscus',
		description: '在静态博客中接入 Giscus 评论系统',
		categories: ['建站'],
		tags: ['Giscus', 'Nuxt'],
		published: '2026-08-05T10:00:00.000Z',
	},
	{
		path: '/2026/10004-weixin-hermes-bot',
		title: 'Giscus 进阶实践与 Hermes 机器人',
		description: '结合自动化脚本推送文章评论通知',
		categories: ['自动化'],
		tags: ['Hermes', 'Bot'],
		published: '2026-08-04T10:00:00.000Z',
	},
	{
		path: '/2026/10003-terminal-setup',
		title: '打造更顺手的 macOS 终端环境',
		description: '探讨 Giscus 与日常命令行提效配置',
		categories: ['效率'],
		tags: ['macOS', 'Terminal'],
		published: '2026-08-03T10:00:00.000Z',
	},
	{
		path: '/2026/10002-tag-match',
		title: '前端工程化笔记',
		description: '静态站点构建与部署实践',
		categories: ['工程'],
		tags: ['Giscus', 'CI'],
		published: '2026-08-02T10:00:00.000Z',
	},
	{
		path: '/2026/10001-hello-world',
		title: 'Hello World [C++ & Nuxt]',
		description: '第一篇测试文章，覆盖特殊字符 (.*)+',
		categories: ['随笔'],
		tags: ['C++', 'Nuxt'],
		published: '2026-08-01T10:00:00.000Z',
	},
]

describe('command-search pure utilities', () => {
	it('normalizes queries by stripping control chars, collapsing spaces, and capping length', () => {
		expect(normalizeCommandQuery('  hello\u0000\t\nworld  ')).toBe('hello world')
		expect(normalizeCommandQuery('a'.repeat(120)).length).toBe(MAX_COMMAND_QUERY_LENGTH)
		expect(normalizeCommandQuery(null)).toBe('')
	})

	it('deduplicates, lowercases, and caps query tokens', () => {
		const tokens = tokenizeCommandQuery('Nuxt nuxt t1 t2 t3 t4 t5 t6 t7 t8 t9')
		expect(tokens.length).toBe(MAX_COMMAND_TOKENS)
		expect(tokens[0]).toBe('nuxt')
		expect(tokens.filter(t => t === 'nuxt').length).toBe(1)
	})

	it('identifies editable keyboard targets accurately', () => {
		expect(isEditableKeyboardTarget({ tagName: 'INPUT' })).toBe(true)
		expect(isEditableKeyboardTarget({ tagName: 'textarea' })).toBe(true)
		expect(isEditableKeyboardTarget({ tagName: 'SELECT' })).toBe(true)
		expect(isEditableKeyboardTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
		expect(isEditableKeyboardTarget({ tagName: 'DIV', isContentEditable: false })).toBe(false)
		expect(isEditableKeyboardTarget({ tagName: 'BUTTON' })).toBe(false)
		expect(isEditableKeyboardTarget(null)).toBe(false)
	})

	it('ranks exact title > title prefix > tag match > description match deterministically', () => {
		const hits = searchCommandEntries(sampleEntries, 'Giscus', 8)
		expect(hits.map(h => h.entry.path)).toEqual([
			'/2026/10005-blog-giscus-comment',
			'/2026/10004-weixin-hermes-bot',
			'/2026/10002-tag-match',
			'/2026/10003-terminal-setup',
		])
		expect(hits[0]!.score).toBeGreaterThan(hits[1]!.score)
		expect(hits[1]!.score).toBeGreaterThan(hits[2]!.score)
		expect(hits[2]!.score).toBeGreaterThan(hits[3]!.score)
	})

	it('returns recent posts for empty query and enforces multi-token AND semantics', () => {
		const recent = searchCommandEntries(sampleEntries, '   ', 3)
		expect(recent.map(r => r.entry.path)).toEqual([
			'/2026/10005-blog-giscus-comment',
			'/2026/10004-weixin-hermes-bot',
			'/2026/10003-terminal-setup',
		])

		const multi = searchCommandEntries(sampleEntries, 'Giscus Nuxt', 8)
		expect(multi.map(r => r.entry.path)).toEqual(['/2026/10005-blog-giscus-comment'])

		expect(searchCommandEntries(sampleEntries, 'doesnotexist999', 8)).toEqual([])
	})

	it('splits highlight segments safely without RegExp injection or ReDoS', () => {
		const segs = splitHighlightSegments('Hello [C++ & Nuxt] (.*)+ world', ['[c++', '(.*)+', 'nuxt'])
		expect(segs.filter(s => s.hit).map(s => s.text)).toEqual(['[C++', 'Nuxt', '(.*)+'])
		expect(segs.map(s => s.text).join('')).toBe('Hello [C++ & Nuxt] (.*)+ world')

		const overlapping = splitHighlightSegments('JavaScript', ['java', 'vasc'])
		expect(overlapping).toEqual([
			{ text: 'JavaSc', hit: true },
			{ text: 'ript', hit: false },
		])

		expect(splitHighlightSegments('Plain text', [])).toEqual([{ text: 'Plain text', hit: false }])
	})

	it('builds public search index excluding draft/hidden posts and extra body fields', () => {
		const index = buildPublicSearchIndex([
			{
				path: '/2026/00001-example',
				title: 'Draft Example',
				description: 'secret draft',
				draft: true,
				hidden: false,
				date: '2026-09-01',
			},
			{
				path: '/2026/00002-featured-article-demo',
				title: 'Hidden Demo',
				description: 'hidden',
				draft: false,
				hidden: true,
				date: '2026-09-02',
			},
			{
				path: '/2026/10001-hello-world',
				title: 'Hello World',
				description: 'First post',
				categories: ['随笔'],
				tags: ['Nuxt', 'Blog'],
				date: '2026-08-01',
			},
			{
				path: '/2026/10005-blog-giscus-comment',
				title: 'Giscus 评论系统',
				description: 'Second post',
				categories: ['建站'],
				tags: ['Giscus'],
				date: '2026-08-05 10:00:00',
			},
		])

		expect(index.map(i => i.path)).toEqual([
			'/2026/10005-blog-giscus-comment',
			'/2026/10001-hello-world',
		])
		expect(index[0]!.published).toBe('2026-08-05T02:00:00.000Z')
		expect(Object.keys(index[0]!).sort()).toEqual([
			'categories',
			'description',
			'path',
			'published',
			'tags',
			'title',
		])
	})
})
