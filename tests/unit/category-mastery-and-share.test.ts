import { describe, expect, it } from 'vitest'
import {
	buildArticleShareBrief,
	MAX_SHARE_BRIEF_BYTES,
	MAX_SHARE_TAGS,
	sanitizeShareInlineText,
} from '../../app/utils/articleSummaryCard'
import {
	computeCategoryMasteryMatrix,
	UNCLASSIFIED_CATEGORY_LABEL,
} from '../../app/utils/categoryMastery'

describe('computeCategoryMasteryMatrix', () => {
	it('handles empty/null inputs safely with zero denominators', () => {
		const empty = computeCategoryMasteryMatrix([])
		expect(empty).toEqual({
			totalArticles: 0,
			totalCategories: 0,
			totalMinutes: 0,
			readMinutes: 0,
			remainingMinutes: 0,
			overallMasteryPct: 0,
			rows: [],
		})
		expect(computeCategoryMasteryMatrix(null).rows).toEqual([])
	})

	it('conserves exact article and reading-time totals across categories including unclassified', () => {
		const articles = [
			{
				path: '/2026/a1',
				title: 'A1',
				categories: ['工程实践'],
				readingTime: { minutes: 10 },
			},
			{
				path: '/2026/a2',
				title: 'A2',
				categories: ['工程实践'],
				readingTime: { minutes: 8 },
			},
			{
				path: '/2026/a3',
				title: 'A3',
				categories: ['工程实践'],
				readingTime: { minutes: 6 },
			},
			{
				path: '/2026/b1',
				title: 'B1',
				categories: ['随笔'],
				readingTime: { minutes: 4 },
			},
			{
				path: '/2026/c1',
				title: 'C1',
				categories: [],
				readingTime: { minutes: 5 },
			},
		]

		const matrix = computeCategoryMasteryMatrix(articles, {
			readingHistory: [
				{ path: '/2026/a1', title: 'A1', progressPct: 95, visitedAt: 1000 },
				{ path: '/2026/a2', title: 'A2', progressPct: 50, visitedAt: 2000 },
				{ path: '/2026/b1', title: 'B1', progressPct: 100, visitedAt: 3000 },
				// 重复路径取更高进度
				{ path: '/2026/a2', title: 'A2', progressPct: 25, visitedAt: 1500 },
			],
			bookmarks: [
				{ path: '/2026/a1', title: 'A1', savedAt: 1000 },
				{ path: '/2026/a3', title: 'A3', savedAt: 1000 },
			],
			notesEntries: [
				{ path: '/2026/a2', title: 'A2', content: '核心结论', updatedAt: 2000 },
				{ path: '/2026/b1', title: 'B1', content: '   ', updatedAt: 2000 },
			],
		})

		expect(matrix.totalArticles).toBe(5)
		expect(matrix.totalCategories).toBe(3)
		expect(matrix.totalMinutes).toBe(33)
		// a1: 10 (finished), a2: round(8*0.5)=4 (in-progress), a3: 0, b1: 4 (finished), c1: 0 => 18
		expect(matrix.readMinutes).toBe(18)
		expect(matrix.remainingMinutes).toBe(15)
		expect(matrix.overallMasteryPct).toBe(40) // 2 / 5

		// Exact conservation across rows
		expect(matrix.rows.reduce((sum, r) => sum + r.totalArticles, 0)).toBe(matrix.totalArticles)
		expect(matrix.rows.reduce((sum, r) => sum + r.totalMinutes, 0)).toBe(matrix.totalMinutes)
		expect(matrix.rows.reduce((sum, r) => sum + r.readMinutes, 0)).toBe(matrix.readMinutes)
		expect(matrix.rows.reduce((sum, r) => sum + r.remainingMinutes, 0)).toBe(matrix.remainingMinutes)

		// Filterable categories sorted by totalArticles desc; unclassified always last
		expect(matrix.rows.map(r => r.category)).toEqual(['工程实践', '随笔', UNCLASSIFIED_CATEGORY_LABEL])

		const eng = matrix.rows[0]!
		expect(eng.filterable).toBe(true)
		expect(eng.totalArticles).toBe(3)
		expect(eng.finishedArticles).toBe(1)
		expect(eng.inProgressArticles).toBe(1)
		expect(eng.unreadArticles).toBe(1)
		expect(eng.bookmarkedArticles).toBe(2)
		expect(eng.notedArticles).toBe(1)
		expect(eng.totalMinutes).toBe(24)
		expect(eng.readMinutes).toBe(14)
		expect(eng.remainingMinutes).toBe(10)
		expect(eng.masteryPct).toBe(33)

		const essay = matrix.rows[1]!
		expect(essay.masteryPct).toBe(100)
		expect(essay.remainingMinutes).toBe(0)
		expect(essay.notedArticles).toBe(0) // whitespace-only note ignored

		const uncat = matrix.rows[2]!
		expect(uncat.filterable).toBe(false)
		expect(uncat.unreadArticles).toBe(1)
		expect(uncat.masteryPct).toBe(0)
	})
})

describe('buildArticleShareBrief', () => {
	it('formats clean share brief with optional sanitized single-line note excerpt and canonical URL', () => {
		const brief = buildArticleShareBrief(
			{
				title: '博客 Giscus 评论接入实践',
				description: '零后端接入 GitHub Discussions 评论与主题联动。',
				path: '/2026/10005-blog-giscus-comment',
				readingMinutes: 6,
				categories: ['建站笔记'],
				tags: ['Nuxt', 'Giscus', 'nuxt', 'SEO', 'Cloudflare', 'ExtraTagIgnored'],
				siteOrigin: 'https://blog.sakimu.com',
				siteTitle: 'Sakimu Blog',
			},
			{
				noteExcerpt: '第一行：<script>alert(1)</script>\n\t第二行\u202E反转控制符要点',
			},
		)

		expect(brief.hasNoteExcerpt).toBe(true)
		expect(brief.truncated).toBe(false)
		expect(brief.url).toBe('https://blog.sakimu.com/2026/10005-blog-giscus-comment')
		expect(brief.text).toContain('【博客 Giscus 评论接入实践】— Sakimu Blog')
		expect(brief.text).toContain('摘要：零后端接入 GitHub Discussions 评论与主题联动。')
		expect(brief.text).toContain('预计阅读 6 分钟 · 分类：建站笔记 · #Nuxt #Giscus #SEO #Cloudflare #ExtraTagIgnored')
		// Deduped case-insensitively and capped at MAX_SHARE_TAGS
		const tagMatches = brief.text.match(/#[^\s·]+/g) ?? []
		expect(tagMatches.length).toBeLessThanOrEqual(MAX_SHARE_TAGS)
		// Sanitized single-line note with HTML brackets escaped & bidi/control chars stripped
		expect(brief.text).toContain('笔记摘录：第一行：&lt;script&gt;alert(1)&lt;/script&gt; 第二行反转控制符要点')
		expect(brief.text).not.toContain('<script>')
		expect(brief.text).not.toContain('\u202E')
		expect(brief.text).toContain('全文链接：https://blog.sakimu.com/2026/10005-blog-giscus-comment')
	})

	it('omits note line when empty and clamps UTF-8 codepoints safely without splitting emoji/CJK', () => {
		const minimal = buildArticleShareBrief({
			title: '',
			path: '/2026/demo',
		})
		expect(minimal.hasNoteExcerpt).toBe(false)
		expect(minimal.text).toContain('【无标题文章】')
		expect(minimal.text).not.toContain('笔记摘录：')
		expect(minimal.text).toContain('全文链接：https://blog.sakimu.com/2026/demo')

		const clamped = buildArticleShareBrief(
			{
				title: '中文标题🚀'.repeat(40),
				description: '深度架构评测说明🔥'.repeat(50),
				path: '/2026/long-post',
			},
			{ maxBytes: 180 },
		)
		expect(clamped.truncated).toBe(true)
		expect(clamped.byteLength).toBeLessThanOrEqual(180)
		expect(clamped.byteLength).toBeLessThanOrEqual(MAX_SHARE_BRIEF_BYTES)
		expect(clamped.text.includes('\uFFFD')).toBe(false)
		expect(sanitizeShareInlineText('a\x00\x07b\r\nc', 20)).toBe('a b c')
	})
})
