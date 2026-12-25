import { describe, expect, it } from 'vitest'
import { buildReaderKnowledgePackMarkdown } from '../../app/utils/knowledgePack'
import {
	addChecklistItem,
	clearChecklistForPath,
	countChecklistProgress,
	getChecklistForPath,
	MAX_CHECKLIST_ITEM_CHARS,
	MAX_CHECKLIST_ITEMS_PER_ARTICLE,
	MAX_CHECKLIST_PATHS,
	parseStudyChecklists,
	removeChecklistItem,
	sanitizeChecklistItemText,
	STUDY_CHECKLIST_STORAGE_KEY,
	toggleChecklistItem,
	tryReadStudyChecklists,
	writeStudyChecklists,
} from '../../app/utils/studyChecklist'
import {
	computeTagCooccurrencePairs,
	isTagPairSelected,
} from '../../app/utils/tagClusters'

describe('tag co-occurrence & topic-bridge explorer (R98)', () => {
	it('computes canonical tag pairs >= 2 with Jaccard %, read/unread split, and deterministic tie-breaking', () => {
		const articles = [
			{ path: '/2026/a1', title: 'A1', tags: ['Nuxt', 'Vue', 'nuxt', 'SEO'] },
			{ path: '/2026/a2', title: 'A2', tags: ['Vue', 'Nuxt', 'TypeScript'] },
			{ path: '/2026/a3', title: 'A3', tags: ['Nuxt', 'SEO', 'TypeScript'] },
			{ path: '/2026/a4', title: 'A4', tags: ['Docker', 'Linux'] },
		]
		const readingHistory = [
			{ path: '/2026/a1', title: 'A1', progressPct: 100, updatedAt: 1_766_600_000_000 },
			{ path: '/2026/a2', title: 'A2', progressPct: 40, updatedAt: 1_766_600_100_000 },
		]

		const result = computeTagCooccurrencePairs(articles, { readingHistory })
		expect(result.totalArticles).toBe(4)
		expect(result.minPairCount).toBe(2)
		// Eligible pairs (>=2): (Nuxt, SEO)=2, (Nuxt, TypeScript)=2, (Nuxt, Vue)=2
		expect(result.pairs.length).toBe(3)
		// Jaccard for each:
		// Nuxt=3, Vue=2 -> union=3 -> 2/3 = 67%
		// Nuxt=3, SEO=2 -> union=3 -> 2/3 = 67%
		// Nuxt=3, TypeScript=2 -> union=3 -> 2/3 = 67%
		// Deterministic tie-breaking by tagA then tagB (zh-CN locale):
		expect(result.pairs.map(p => [p.tagA, p.tagB])).toEqual([
			['Nuxt', 'SEO'],
			['Nuxt', 'TypeScript'],
			['Nuxt', 'Vue'],
		])

		const nuxtVue = result.pairs.find(p => p.tagB === 'Vue')!
		expect(nuxtVue.pairCount).toBe(2)
		expect(nuxtVue.jaccardPct).toBe(67)
		expect(nuxtVue.finishedCount).toBe(1)
		expect(nuxtVue.unreadCount).toBe(1)
		expect(nuxtVue.pairKey).toBe('nuxt||vue')

		expect(isTagPairSelected(['Nuxt', 'Vue'], 'Vue', 'Nuxt')).toBe(true)
		expect(isTagPairSelected(['Nuxt'], 'Nuxt', 'Vue')).toBe(false)
		expect(isTagPairSelected(['Nuxt', 'Vue', 'SEO'], 'Nuxt', 'Vue')).toBe(false)

		// Empty / single-tag safety
		const empty = computeTagCooccurrencePairs([{ path: '/only', tags: ['Solo'] }])
		expect(empty.pairs).toEqual([])
		expect(empty.totalEligiblePairs).toBe(0)
	})
})

describe('article local key-takeaways study checklist & R95 knowledge pack integration (R98)', () => {
	it('enforces CRUD, bounds (<= 64 paths, <= 12 items, <= 200 chars), sanitization, and restricted-storage fallback', () => {
		expect(sanitizeChecklistItemText('  验证\u202E配置\x07\n\t清单  ')).toBe('验证配置 清单')
		expect(Array.from(sanitizeChecklistItemText('字'.repeat(250))).length).toBe(MAX_CHECKLIST_ITEM_CHARS)

		let entries = parseStudyChecklists(null)
		expect(entries).toEqual([])
		expect(parseStudyChecklists('{corrupt-json')).toEqual([])

		const add1 = addChecklistItem(entries, {
			path: '/2026/10005-blog-giscus-comment?foo=1#top',
			title: 'Giscus 评论接入',
			text: '确认 repoId 与 <b>categoryId</b>',
			nowMs: 1_766_600_000_000,
		})
		expect(add1.added).toBe(true)
		expect(add1.item?.done).toBe(false)
		entries = add1.entries

		// Duplicate rejected case-insensitively
		const dup = addChecklistItem(entries, {
			path: '/2026/10005-blog-giscus-comment',
			text: '确认 repoId 与 <b>categoryId</b>',
			nowMs: 1_766_600_001_000,
		})
		expect(dup.added).toBe(false)
		expect(dup.duplicate).toBe(true)

		// Toggle done -> 1/1 (100%)
		const toggled = toggleChecklistItem(entries, '/2026/10005-blog-giscus-comment', add1.item!.id, 1_766_600_002_000)
		expect(toggled.changed).toBe(true)
		entries = toggled.entries
		expect(countChecklistProgress(getChecklistForPath(entries, '/2026/10005-blog-giscus-comment'))).toEqual({
			done: 1,
			total: 1,
			pct: 100,
		})

		// Fill to MAX_CHECKLIST_ITEMS_PER_ARTICLE (12), 13th hits limitReached
		for (let i = 2; i <= MAX_CHECKLIST_ITEMS_PER_ARTICLE; i += 1) {
			const res = addChecklistItem(entries, {
				path: '/2026/10005-blog-giscus-comment',
				text: `要点 #${i}`,
				nowMs: 1_766_600_000_000 + i * 1000,
			})
			expect(res.added).toBe(true)
			entries = res.entries
		}
		const overLimit = addChecklistItem(entries, {
			path: '/2026/10005-blog-giscus-comment',
			text: '超出第 13 条',
			nowMs: 1_766_600_099_000,
		})
		expect(overLimit.added).toBe(false)
		expect(overLimit.limitReached).toBe(true)

		// Cap paths at MAX_CHECKLIST_PATHS (64)
		let many = entries
		for (let p = 1; p <= MAX_CHECKLIST_PATHS + 5; p += 1) {
			many = addChecklistItem(many, {
				path: `/2026/p-${p}`,
				text: `路径要点 ${p}`,
				nowMs: 1_766_601_000_000 + p * 1000,
			}).entries
		}
		expect(many.length).toBe(MAX_CHECKLIST_PATHS)

		// Remove single item & clear path
		const removed = removeChecklistItem(entries, '/2026/10005-blog-giscus-comment', add1.item!.id)
		expect(removed.changed).toBe(true)
		expect(getChecklistForPath(removed.entries, '/2026/10005-blog-giscus-comment').length).toBe(MAX_CHECKLIST_ITEMS_PER_ARTICLE - 1)
		const cleared = clearChecklistForPath(removed.entries, '/2026/10005-blog-giscus-comment')
		expect(cleared.changed).toBe(true)
		expect(cleared.entries.length).toBe(0)

		// Working vs throwing storage
		const mem = new Map<string, string>()
		const fakeStorage = {
			getItem: (k: string) => mem.get(k) ?? null,
			setItem: (k: string, v: string) => { mem.set(k, v) },
		}
		expect(writeStudyChecklists(entries, fakeStorage)).toBe(true)
		expect(mem.has(STUDY_CHECKLIST_STORAGE_KEY)).toBe(true)
		const readBack = tryReadStudyChecklists(fakeStorage)
		expect(readBack.ok).toBe(true)
		expect(readBack.entries.length).toBe(1)

		const throwingStorage = {
			getItem: () => { throw new Error('SecurityError') },
			setItem: () => { throw new Error('QuotaExceededError') },
		}
		expect(tryReadStudyChecklists(throwingStorage)).toEqual({ ok: false, entries: [] })
		expect(writeStudyChecklists(entries, throwingStorage)).toBe(false)
	})

	it('appends HTML/Markdown-escaped checklist items into R95 buildReaderKnowledgePackMarkdown cleanly', () => {
		let checklists = addChecklistItem([], {
			path: '/2026/10005-blog-giscus-comment',
			title: 'Giscus 评论接入',
			text: '校验 <script>alert(1)</script> | 权限',
			nowMs: 1_766_600_000_000,
		}).entries
		checklists = toggleChecklistItem(checklists, '/2026/10005-blog-giscus-comment', checklists[0]!.items[0]!.id).entries
		checklists = addChecklistItem(checklists, {
			path: '/2026/10005-blog-giscus-comment',
			text: '补全深浅色主题同步',
			nowMs: 1_766_600_005_000,
		}).entries

		const pack = buildReaderKnowledgePackMarkdown({
			articles: [
				{ path: '/2026/10005-blog-giscus-comment', title: 'Giscus 评论接入', categories: ['技术折腾'], readingTime: { minutes: 5 } },
			],
			checklistEntries: checklists,
			nowMs: 1_766_600_010_000,
		})

		expect(pack.checklistItemCount).toBe(2)
		expect(pack.markdown).toContain('- [x] 校验 &lt;script&gt;alert(1)&lt;/script&gt; \\| 权限')
		expect(pack.markdown).toContain('- [ ] 补全深浅色主题同步')
		expect(pack.markdown).not.toContain('<script>')
	})
})
