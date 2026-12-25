import type { BookmarkEntry } from '~~/shared/utils/bookmarks'
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ReadingNoteEntry } from '~~/shared/utils/reading-notes'
import type { ReadingDigestArticle } from './readingDigest'
import type { ArticleChecklistEntry, StudyChecklistItem } from './studyChecklist'
import { normalizeArchiveToken } from '~~/shared/utils/archive-filter'
import { buildCanonicalArticleUrl, escapeMarkdownLinkLabel } from '~~/shared/utils/reader-prefs'
import { computeMonthlyReadingGoalProgress, DEFAULT_MONTHLY_READING_GOAL } from '~~/shared/utils/reading-goal'
import { formatReadingProgressLabel, normalizeHistoryPath } from '~~/shared/utils/reading-history'
import { normalizeNotePath, sanitizeNoteText } from '~~/shared/utils/reading-notes'
import { computeCategoryMasteryMatrix, UNCLASSIFIED_CATEGORY_LABEL } from './categoryMastery'
import { buildHistoryProgressMap, resolveArticleReadingMinutes } from './readingDigest'
import { computeReadingStreakHeatmap } from './readingStreak'

export const KNOWLEDGE_PACK_FILENAME = 'sakimu-knowledge-pack.md'
export const MAX_KNOWLEDGE_PACK_BYTES = 65_536

export interface ReaderKnowledgePackInput {
	articles: readonly ReadingDigestArticle[]
	readingHistory?: readonly ReadingHistoryEntry[]
	bookmarks?: readonly BookmarkEntry[]
	notesEntries?: readonly ReadingNoteEntry[]
	checklistEntries?: readonly ArticleChecklistEntry[]
	monthlyGoal?: number
	siteOrigin?: string
	siteTitle?: string
	nowMs?: number
	maxBytes?: number
}

export interface ReaderKnowledgePackResult {
	markdown: string
	filename: string
	byteLength: number
	truncated: boolean
	totalArticles: number
	categoryCount: number
	bookmarkedCount: number
	notedCount: number
	checklistItemCount: number
}

const invisibleFormatRe = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g
const whitespaceRe = /\s+/g

function stripControlChars(input: string): string {
	let out = ''
	for (let i = 0; i < input.length; i += 1) {
		const code = input.charCodeAt(i)
		if ((code >= 0 && code <= 0x1F) || (code >= 0x7F && code <= 0x9F))
			out += ' '
		else
			out += input[i]
	}
	return out
}

function escapePackInline(raw: unknown, maxChars = 160): string {
	if (typeof raw !== 'string')
		return ''
	const cleaned = stripControlChars(raw)
		.replace(invisibleFormatRe, '')
		.replace(whitespaceRe, ' ')
		.trim()
	if (!cleaned)
		return ''
	const chars = Array.from(cleaned)
	const bounded = chars.length > maxChars
		? `${chars.slice(0, Math.max(1, maxChars - 1)).join('').trimEnd()}…`
		: cleaned
	return bounded
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('|', '\\|')
		.replaceAll('`', '\\`')
		.replaceAll('[', '\\[')
		.replaceAll(']', '\\]')
}

function escapePackNoteLine(raw: string): string {
	return stripControlChars(raw)
		.replace(invisibleFormatRe, '')
		.trim()
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('|', '\\|')
		.replaceAll('`', '\\`')
		.replaceAll('[', '\\[')
		.replaceAll(']', '\\]')
}

function clampUtf8CodePoints(text: string, maxBytes: number): { text: string, byteLength: number, truncated: boolean } {
	const encoder = new TextEncoder()
	const rawBytes = encoder.encode(text)
	if (rawBytes.byteLength <= maxBytes)
		return { text, byteLength: rawBytes.byteLength, truncated: false }

	const suffix = '\n\n> （已按 64 KiB 上限安全截断）\n'
	const suffixBytes = encoder.encode(suffix).byteLength
	const budget = Math.max(0, maxBytes - suffixBytes)
	let used = 0
	let out = ''
	for (const ch of text) {
		const chBytes = encoder.encode(ch).byteLength
		if (used + chBytes > budget)
			break
		out += ch
		used += chBytes
	}
	const finalText = `${out.trimEnd()}${suffix}`
	return {
		text: finalText,
		byteLength: encoder.encode(finalText).byteLength,
		truncated: true,
	}
}

export function buildReaderKnowledgePackMarkdown(
	input: ReaderKnowledgePackInput,
): ReaderKnowledgePackResult {
	const articles = Array.isArray(input.articles) ? input.articles : []
	const readingHistory = Array.isArray(input.readingHistory) ? input.readingHistory : []
	const bookmarks = Array.isArray(input.bookmarks) ? input.bookmarks : []
	const notesEntries = Array.isArray(input.notesEntries) ? input.notesEntries : []
	const checklistEntries = Array.isArray(input.checklistEntries) ? input.checklistEntries : []
	const siteOrigin = input.siteOrigin || 'https://blog.sakimu.com'
	const siteTitle = escapePackInline(input.siteTitle || 'Sakimu Blog', 80) || 'Sakimu Blog'
	const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) && input.nowMs > 0
		? input.nowMs
		: Date.now()
	const maxBytes = typeof input.maxBytes === 'number' && Number.isFinite(input.maxBytes) && input.maxBytes >= 256
		? Math.min(Math.trunc(input.maxBytes), MAX_KNOWLEDGE_PACK_BYTES)
		: MAX_KNOWLEDGE_PACK_BYTES

	const goal = computeMonthlyReadingGoalProgress(
		readingHistory,
		input.monthlyGoal ?? DEFAULT_MONTHLY_READING_GOAL,
		{ nowMs },
	)
	const streak = computeReadingStreakHeatmap(readingHistory, { nowMs })
	const mastery = computeCategoryMasteryMatrix(articles, {
		readingHistory,
		bookmarks,
		notesEntries,
	})
	const historyMap = buildHistoryProgressMap(readingHistory)

	const articleByPath = new Map<string, ReadingDigestArticle>()
	for (const article of articles) {
		const norm = normalizeHistoryPath(article?.path)
		if (norm && !articleByPath.has(norm))
			articleByPath.set(norm, article)
	}

	const bookmarkedMap = new Map<string, BookmarkEntry>()
	for (const bm of bookmarks) {
		const norm = normalizeHistoryPath(bm?.path)
		if (norm && !bookmarkedMap.has(norm))
			bookmarkedMap.set(norm, bm)
	}

	const notesMap = new Map<string, { title: string, content: string }>()
	for (const note of notesEntries) {
		const norm = normalizeNotePath(note?.path)
		const content = sanitizeNoteText(note?.content)
		if (norm && content && !notesMap.has(norm)) {
			notesMap.set(norm, { title: note?.title || '', content })
		}
	}

	const checklistMap = new Map<string, { title: string, items: StudyChecklistItem[] }>()
	let checklistItemCount = 0
	for (const entry of checklistEntries) {
		const norm = normalizeNotePath(entry?.path)
		const validItems = Array.isArray(entry?.items)
			? entry.items.filter((item: StudyChecklistItem) => Boolean(item && typeof item.text === 'string' && item.text.trim()))
			: []
		if (norm && validItems.length > 0 && !checklistMap.has(norm)) {
			checklistMap.set(norm, { title: entry?.title || '', items: validItems })
			checklistItemCount += validItems.length
		}
	}

	const curatedPaths = new Set<string>([...bookmarkedMap.keys(), ...notesMap.keys(), ...checklistMap.keys()])
	const grouped = new Map<string, Array<{
		path: string
		title: string
		minutes: number
		bookmarked: boolean
		progress?: number
		noteContent?: string
		checklistItems?: StudyChecklistItem[]
	}>>()

	for (const path of curatedPaths) {
		const article = articleByPath.get(path)
		const category = normalizeArchiveToken(article?.categories?.[0]) ?? UNCLASSIFIED_CATEGORY_LABEL
		const title = article?.title || bookmarkedMap.get(path)?.title || notesMap.get(path)?.title || checklistMap.get(path)?.title || path
		const minutes = article ? resolveArticleReadingMinutes(article) : 0
		const bucket = grouped.get(category) ?? []
		bucket.push({
			path,
			title,
			minutes,
			bookmarked: bookmarkedMap.has(path),
			progress: historyMap.get(path),
			noteContent: notesMap.get(path)?.content,
			checklistItems: checklistMap.get(path)?.items,
		})
		grouped.set(category, bucket)
	}

	const generatedUtc = new Date(nowMs).toISOString().slice(0, 16).replace('T', ' ')
	const lines: string[] = [
		`# ${siteTitle} · 个人阅读知识汇总`,
		'',
		`- 导出时间（UTC）：${generatedUtc}`,
		`- 站内规模：共 ${mastery.totalArticles} 篇文章 · ${mastery.totalCategories} 个分类 · 总预计阅读 ${mastery.totalMinutes} 分钟`,
		'- 隐私说明：全部数据由浏览器本地离线汇总，可直接导入 Obsidian / Notion 等笔记库。',
		'',
		'## 1. 月度目标与近 28 天阅读节律',
		'',
		`- ${goal.monthKey} 月度完读目标：已完成 ${goal.finishedCount} / ${goal.targetCount} 篇（${goal.completionPct}% · ${goal.paceLabel} · 剩余 ${goal.remainingCount} 篇）`,
		`- 近 28 天阅读活跃：活跃 ${streak.activeDaysLast28} 天（${streak.activeRatePct}%）· 近 7 天活跃 ${streak.activeDaysLast7} 天 · 28 天完读 ${streak.finishedLast28} 篇`,
		`- 阅读连击：当前连击 ${streak.currentStreakDays} 天 · 最长连击 ${streak.longestStreakDays} 天`,
		'',
		'## 2. 分类掌握度与剩余时长矩阵',
		'',
	]

	if (mastery.rows.length === 0) {
		lines.push('> 当前暂无可统计的文章分类。', '')
	}
	else {
		lines.push('| 分类 | 总篇数 | 已完读 | 掌握度 | 剩余 / 总时长 | 收藏 / 笔记 |')
		lines.push('| --- | ---: | ---: | ---: | ---: | ---: |')
		for (const row of mastery.rows) {
			const safeCat = escapePackInline(row.category, 48) || UNCLASSIFIED_CATEGORY_LABEL
			lines.push(
				`| ${safeCat} | ${row.totalArticles} | ${row.finishedArticles} | ${row.masteryPct}% | ${row.remainingMinutes} / ${row.totalMinutes} 分钟 | ${row.bookmarkedArticles} / ${row.notedArticles} |`,
			)
		}
		lines.push('')
	}

	lines.push('## 3. 收藏文章与学习笔记（按分类整理）', '')

	if (grouped.size === 0) {
		lines.push('> 当前暂无收藏文章或学习笔记，可在任意文章页点击「收藏」或「笔记」沉淀知识。', '')
	}
	else {
		const sortedCategories = [...grouped.keys()].sort((a, b) => {
			if (a === UNCLASSIFIED_CATEGORY_LABEL)
				return 1
			if (b === UNCLASSIFIED_CATEGORY_LABEL)
				return -1
			return a.localeCompare(b, 'zh-CN')
		})

		for (const cat of sortedCategories) {
			const items = grouped.get(cat) ?? []
			items.sort((a, b) => a.path.localeCompare(b.path))
			lines.push(`### ${escapePackInline(cat, 48)}（${items.length} 篇）`, '')
			for (const item of items) {
				const safeLabel = escapeMarkdownLinkLabel(item.title)
				const safeUrl = buildCanonicalArticleUrl(item.path, siteOrigin)
					.replaceAll('(', '%28')
					.replaceAll(')', '%29')
				const badges: string[] = []
				if (item.minutes > 0)
					badges.push(`约 ${item.minutes} 分钟`)
				if (item.bookmarked)
					badges.push('已收藏')
				if (item.progress !== undefined)
					badges.push(formatReadingProgressLabel(item.progress))
				const suffix = badges.length > 0 ? ` — ${badges.join(' · ')}` : ''
				lines.push(`- [${safeLabel}](${safeUrl})${suffix}`)
				if (item.noteContent) {
					const noteLines = item.noteContent.split('\n').filter(l => l.trim().length > 0)
					for (const nl of noteLines)
						lines.push(`  > ${escapePackNoteLine(nl)}`)
				}
				if (item.checklistItems && item.checklistItems.length > 0) {
					for (const ci of item.checklistItems) {
						const safeText = escapePackInline(ci.text, 200)
						if (safeText)
							lines.push(`  - [${ci.done ? 'x' : ' '}] ${safeText}`)
					}
				}
			}
			lines.push('')
		}
	}

	const clamped = clampUtf8CodePoints(`${lines.join('\n').trimEnd()}\n`, maxBytes)
	return {
		markdown: clamped.text,
		filename: KNOWLEDGE_PACK_FILENAME,
		byteLength: clamped.byteLength,
		truncated: clamped.truncated,
		totalArticles: mastery.totalArticles,
		categoryCount: mastery.totalCategories,
		bookmarkedCount: bookmarkedMap.size,
		notedCount: notesMap.size,
		checklistItemCount,
	}
}
