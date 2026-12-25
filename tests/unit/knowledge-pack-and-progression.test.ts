import { describe, expect, it } from 'vitest'
import { computeCategoryProgression } from '../../app/utils/articleProgression'
import { UNCLASSIFIED_CATEGORY_LABEL } from '../../app/utils/categoryMastery'
import {
	buildReaderKnowledgePackMarkdown,
	KNOWLEDGE_PACK_FILENAME,
	MAX_KNOWLEDGE_PACK_BYTES,
} from '../../app/utils/knowledgePack'

describe('buildReaderKnowledgePackMarkdown', () => {
	it('unites monthly goal, 28d streak, category mastery table, and grouped bookmarks/notes with escaping and UTF-8 clamping', () => {
		const nowMs = Date.parse('2026-12-25T08:00:00+08:00')
		const articles = [
			{
				path: '/2026/a1',
				title: 'Nuxt 4 静态优化',
				categories: ['建站笔记'],
				readingTime: { minutes: 6 },
			},
			{
				path: '/2026/a2',
				title: 'Giscus 评论接入 | 实践',
				categories: ['建站笔记'],
				readingTime: { minutes: 4 },
			},
			{
				path: '/2026/b1',
				title: '终端效率指南',
				categories: ['效率工具'],
				readingTime: { minutes: 5 },
			},
		]

		const pack = buildReaderKnowledgePackMarkdown({
			articles,
			readingHistory: [
				{ path: '/2026/a1', title: 'Nuxt 4 静态优化', progressPct: 100, visitedAt: nowMs - 3_600_000 },
				{ path: '/2026/b1', title: '终端效率指南', progressPct: 50, visitedAt: nowMs - 86_400_000 },
			],
			bookmarks: [
				{ path: '/2026/a1', title: 'Nuxt 4 静态优化', savedAt: nowMs },
			],
			notesEntries: [
				{
					path: '/2026/a2',
					title: 'Giscus 评论接入',
					content: '核心要点：<script>alert(1)</script>\n\u202E第二行 `code`',
					updatedAt: nowMs,
				},
			],
			monthlyGoal: 5,
			siteOrigin: 'https://blog.sakimu.com',
			siteTitle: 'Sakimu Blog',
			nowMs,
		})

		expect(pack.filename).toBe(KNOWLEDGE_PACK_FILENAME)
		expect(pack.truncated).toBe(false)
		expect(pack.byteLength).toBeLessThanOrEqual(MAX_KNOWLEDGE_PACK_BYTES)
		expect(pack.totalArticles).toBe(3)
		expect(pack.categoryCount).toBe(2)
		expect(pack.bookmarkedCount).toBe(1)
		expect(pack.notedCount).toBe(1)
		expect(pack.markdown).toContain('# Sakimu Blog · 个人阅读知识汇总')
		expect(pack.markdown).toContain('## 1. 月度目标与近 28 天阅读节律')
		expect(pack.markdown).toContain('2026-12 月度完读目标：已完成 1 / 5 篇')
		expect(pack.markdown).toContain('当前连击 2 天')
		expect(pack.markdown).toContain('## 2. 分类掌握度与剩余时长矩阵')
		expect(pack.markdown).toContain('| 建站笔记 | 2 | 1 | 50% | 4 / 10 分钟 | 1 / 1 |')
		expect(pack.markdown).toContain('## 3. 收藏文章与学习笔记（按分类整理）')
		expect(pack.markdown).toContain('### 建站笔记（2 篇）')
		expect(pack.markdown).toContain('https://blog.sakimu.com/2026/a1')
		expect(pack.markdown).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
		expect(pack.markdown).not.toContain('<script>')
		expect(pack.markdown).not.toContain('\u202E')

		// Empty state renders clean guidance without throwing
		const empty = buildReaderKnowledgePackMarkdown({ articles: [], nowMs })
		expect(empty.categoryCount).toBe(0)
		expect(empty.markdown).toContain('当前暂无收藏文章或学习笔记')

		// UTF-8 codepoint-safe clamping never produces replacement char
		const huge = buildReaderKnowledgePackMarkdown({
			articles,
			notesEntries: [{ path: '/2026/a1', title: 'A1', content: '中文知识笔记🚀'.repeat(400), updatedAt: nowMs }],
			nowMs,
			maxBytes: 420,
		})
		expect(huge.truncated).toBe(true)
		expect(huge.byteLength).toBeLessThanOrEqual(420)
		expect(huge.markdown.includes('\uFFFD')).toBe(false)
	})
})

describe('computeCategoryProgression', () => {
	const pool = [
		{ path: '/2026/p3', title: '第三篇', date: '2026-03-01', categories: ['建站'], readingTime: { minutes: 8 } },
		{ path: '/2026/p1', title: '第一篇', date: '2026-01-01', categories: ['建站'], readingTime: { minutes: 4 } },
		{ path: '/2026/p2', title: '第二篇', date: '2026-02-01', categories: ['建站'], readingTime: { minutes: 6 } },
		{ path: '/2026/solo', title: '单篇分类', date: '2026-04-01', categories: ['随笔'], readingTime: { minutes: 5 } },
		{ path: '/2026/uncat', title: '无分类文章', date: '2026-05-01', categories: [], readingTime: { minutes: 3 } },
	]

	it('orders siblings chronologically, computes remaining minutes, and recommends next unread with wrap-around', () => {
		const prog1 = computeCategoryProgression('/2026/p1', pool, [
			{ path: '/2026/p1', title: '第一篇', progressPct: 100, visitedAt: 1000 },
		])
		expect(prog1).not.toBeNull()
		expect(prog1!.category).toBe('建站')
		expect(prog1!.currentOrdinal).toBe(1)
		expect(prog1!.totalArticles).toBe(3)
		expect(prog1!.finishedArticles).toBe(1)
		expect(prog1!.masteryPct).toBe(33)
		expect(prog1!.totalMinutes).toBe(18)
		expect(prog1!.remainingMinutes).toBe(14)
		expect(prog1!.archiveHref).toBe(`/archive?category=${encodeURIComponent('建站')}`)
		expect(prog1!.nextUnread).toEqual({
			path: '/2026/p2',
			title: '第二篇',
			minutes: 6,
			ordinal: 2,
		})

		// When viewing last post (p3) and p1 is still unread, wraps around to p1
		const progWrap = computeCategoryProgression('/2026/p3', pool, [
			{ path: '/2026/p2', title: '第二篇', progressPct: 98, visitedAt: 1000 },
		])
		expect(progWrap!.currentOrdinal).toBe(3)
		expect(progWrap!.nextUnread?.path).toBe('/2026/p1')
		expect(progWrap!.nextUnread?.ordinal).toBe(1)

		// When all 3 in category are finished -> isMastered=true, nextUnread=null, remainingMinutes=0
		const progMastered = computeCategoryProgression('/2026/p2', pool, [
			{ path: '/2026/p1', title: '第一篇', progressPct: 100, visitedAt: 1000 },
			{ path: '/2026/p2', title: '第二篇', progressPct: 95, visitedAt: 2000 },
			{ path: '/2026/p3', title: '第三篇', progressPct: 100, visitedAt: 3000 },
		])
		expect(progMastered!.isMastered).toBe(true)
		expect(progMastered!.masteryPct).toBe(100)
		expect(progMastered!.remainingMinutes).toBe(0)
		expect(progMastered!.nextUnread).toBeNull()
	})

	it('handles single-article, unclassified, and missing paths safely', () => {
		const solo = computeCategoryProgression('/2026/solo', pool, [])
		expect(solo!.currentOrdinal).toBe(1)
		expect(solo!.totalArticles).toBe(1)
		expect(solo!.nextUnread).toBeNull()

		const uncat = computeCategoryProgression('/2026/uncat', pool, [])
		expect(uncat!.category).toBe(UNCLASSIFIED_CATEGORY_LABEL)
		expect(uncat!.filterable).toBe(false)
		expect(uncat!.archiveHref).toBe('/archive')

		expect(computeCategoryProgression('/2026/missing', pool, [])).toBeNull()
		expect(computeCategoryProgression('/2026/p1', [], [])).toBeNull()
	})
})
