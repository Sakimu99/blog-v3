import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ReadingNoteEntry } from '~~/shared/utils/reading-notes'
import { buildCanonicalArticleUrl, escapeMarkdownLinkLabel } from '~~/shared/utils/reader-prefs'
import { clampProgressPct, formatReadingProgressLabel, normalizeHistoryPath } from '~~/shared/utils/reading-history'
import { estimateMinutesFromWords } from '~~/shared/utils/reading-meta'
import { normalizeNotePath } from '~~/shared/utils/reading-notes'
import { buildReadingNoteExcerpt } from './readingNotes'

export type ArchiveReadingState = 'all' | 'bookmarked' | 'in-progress' | 'completed' | 'unread' | 'noted'
export type ArchiveDurationFilter = 'all' | 'quick' | 'deep'

export const MAX_READING_LIST_EXPORT = 200
export const READING_LIST_FILENAME = 'sakimu-reading-list.md'
export const COMPLETED_PROGRESS_THRESHOLD = 95
export const QUICK_READ_MAX_MINUTES = 5

export const ARCHIVE_READING_STATE_OPTIONS: ReadonlyArray<{ readonly id: ArchiveReadingState, readonly label: string }> = [
	{ id: 'all', label: '全部状态' },
	{ id: 'bookmarked', label: '已收藏' },
	{ id: 'noted', label: '有笔记' },
	{ id: 'in-progress', label: '阅读中' },
	{ id: 'completed', label: '已读完' },
	{ id: 'unread', label: '未读' },
]

export const ARCHIVE_DURATION_OPTIONS: ReadonlyArray<{ readonly id: ArchiveDurationFilter, readonly label: string }> = [
	{ id: 'all', label: '全部时长' },
	{ id: 'quick', label: '快读 ≤5 分钟' },
	{ id: 'deep', label: '深度 >5 分钟' },
]

export interface ReadingDigestArticle {
	path?: string
	title?: string
	date?: string
	updated?: string
	categories?: readonly string[]
	tags?: readonly string[]
	readingTime?: {
		words?: number
		minutes?: number
	}
}

export interface ReadingStateFilterOptions {
	readingState?: ArchiveReadingState
	duration?: ArchiveDurationFilter
	bookmarkedPaths?: ReadonlySet<string>
	historyEntries?: readonly ReadingHistoryEntry[]
	notesEntries?: readonly ReadingNoteEntry[]
}

export interface ReadingListMarkdownOptions {
	siteOrigin?: string
	siteTitle?: string
	filterSummary?: string
	bookmarkedPaths?: ReadonlySet<string>
	historyEntries?: readonly ReadingHistoryEntry[]
	notesEntries?: readonly ReadingNoteEntry[]
	maxItems?: number
}

export interface ReadingListMarkdownResult {
	markdown: string
	count: number
	totalCount: number
	truncated: boolean
	filename: string
}

const whitespaceRe = /\s+/g

function stripControlChars(input: string): string {
	let out = ''
	for (let i = 0; i < input.length; i += 1) {
		const code = input.charCodeAt(i)
		if ((code >= 0 && code <= 0x1F) || code === 0x7F)
			out += ' '
		else
			out += input[i]
	}
	return out
}

function escapeInlineText(raw: unknown, maxLen = 120): string {
	if (typeof raw !== 'string')
		return ''
	return stripControlChars(raw)
		.replace(whitespaceRe, ' ')
		.trim()
		.slice(0, maxLen)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('|', '\\|')
		.replaceAll('`', '\\`')
}

export function buildHistoryProgressMap(entries: readonly ReadingHistoryEntry[] = []): Map<string, number> {
	const map = new Map<string, number>()
	for (const entry of entries) {
		const norm = normalizeHistoryPath(entry?.path)
		if (!norm)
			continue
		const pct = clampProgressPct(entry.progressPct)
		const prev = map.get(norm)
		if (prev === undefined || pct > prev)
			map.set(norm, pct)
	}
	return map
}

export function resolveArticleReadingMinutes(article: ReadingDigestArticle): number {
	const rawMinutes = article.readingTime?.minutes
	if (typeof rawMinutes === 'number' && Number.isFinite(rawMinutes) && rawMinutes > 0)
		return Math.max(1, Math.ceil(rawMinutes))
	return estimateMinutesFromWords(article.readingTime?.words)
}

export function filterArchiveByReadingState<T extends ReadingDigestArticle>(
	articles: readonly T[],
	options: ReadingStateFilterOptions = {},
): T[] {
	const state = options.readingState ?? 'all'
	const duration = options.duration ?? 'all'
	if (state === 'all' && duration === 'all')
		return [...articles]

	const bookmarked = options.bookmarkedPaths ?? new Set<string>()
	const historyMap = buildHistoryProgressMap(options.historyEntries ?? [])
	const notedPaths = new Set<string>()
	if (state === 'noted') {
		for (const entry of options.notesEntries ?? []) {
			const normNotePath = normalizeNotePath(entry?.path)
			if (normNotePath && typeof entry?.content === 'string' && entry.content.trim())
				notedPaths.add(normNotePath)
		}
	}

	return articles.filter((article) => {
		const normPath = normalizeHistoryPath(article.path)

		if (state !== 'all') {
			const progress = normPath ? historyMap.get(normPath) : undefined
			if (state === 'bookmarked') {
				if (!normPath || !bookmarked.has(normPath))
					return false
			}
			else if (state === 'noted') {
				if (!normPath || !notedPaths.has(normPath))
					return false
			}
			else if (state === 'completed') {
				if (progress === undefined || progress < COMPLETED_PROGRESS_THRESHOLD)
					return false
			}
			else if (state === 'in-progress') {
				if (progress === undefined || progress >= COMPLETED_PROGRESS_THRESHOLD)
					return false
			}
			else if (state === 'unread') {
				if (progress !== undefined)
					return false
			}
		}

		if (duration !== 'all') {
			const minutes = resolveArticleReadingMinutes(article)
			if (duration === 'quick' && (minutes <= 0 || minutes > QUICK_READ_MAX_MINUTES))
				return false
			if (duration === 'deep' && minutes <= QUICK_READ_MAX_MINUTES)
				return false
		}

		return true
	})
}

export function buildReadingListMarkdown(
	articles: readonly ReadingDigestArticle[],
	options: ReadingListMarkdownOptions = {},
): ReadingListMarkdownResult {
	const totalCount = Array.isArray(articles) ? articles.length : 0
	const cap = typeof options.maxItems === 'number' && Number.isFinite(options.maxItems) && options.maxItems > 0
		? Math.min(Math.trunc(options.maxItems), MAX_READING_LIST_EXPORT)
		: MAX_READING_LIST_EXPORT
	const bounded = totalCount > 0 ? articles.slice(0, cap) : []
	const truncated = totalCount > bounded.length

	const siteOrigin = options.siteOrigin || 'https://blog.sakimu.com'
	const siteTitle = escapeInlineText(options.siteTitle || 'Sakimu Blog', 80) || 'Sakimu Blog'
	const filterSummary = escapeInlineText(options.filterSummary || '', 160)
	const bookmarked = options.bookmarkedPaths ?? new Set<string>()
	const historyMap = buildHistoryProgressMap(options.historyEntries ?? [])
	const notesMap = new Map<string, string>()
	for (const entry of options.notesEntries ?? []) {
		const normNotePath = normalizeNotePath(entry?.path)
		if (!normNotePath || notesMap.has(normNotePath))
			continue
		const excerpt = buildReadingNoteExcerpt(entry.content)
		if (excerpt)
			notesMap.set(normNotePath, excerpt)
	}

	const lines: string[] = [
		`# ${siteTitle} · 个人阅读清单`,
		'',
		`- 导出篇数：${bounded.length}${truncated ? ` / ${totalCount}（已按 ${cap} 篇上限截断）` : ''}`,
	]
	if (filterSummary)
		lines.push(`- 筛选条件：${filterSummary}`)
	lines.push('')

	if (bounded.length === 0) {
		lines.push('> 当前筛选条件下暂无匹配文章。')
		return {
			markdown: `${lines.join('\n')}\n`,
			count: 0,
			totalCount: 0,
			truncated: false,
			filename: READING_LIST_FILENAME,
		}
	}

	for (let i = 0; i < bounded.length; i += 1) {
		const article = bounded[i]!
		const safeLabel = escapeMarkdownLinkLabel(article.title || article.path || '无标题文章')
		const safeUrl = buildCanonicalArticleUrl(article.path || '/', siteOrigin)
			.replaceAll('(', '%28')
			.replaceAll(')', '%29')
		const normPath = normalizeHistoryPath(article.path)
		const metaBadges: string[] = []
		const dateText = escapeInlineText(typeof article.date === 'string' ? article.date.slice(0, 10) : '', 20)
		if (dateText)
			metaBadges.push(dateText)
		const minutes = resolveArticleReadingMinutes(article)
		if (minutes > 0)
			metaBadges.push(`约 ${minutes} 分钟`)
		if (normPath && bookmarked.has(normPath))
			metaBadges.push('已收藏')
		const progress = normPath ? historyMap.get(normPath) : undefined
		if (progress !== undefined)
			metaBadges.push(formatReadingProgressLabel(progress))
		const primaryCat = escapeInlineText(article.categories?.[0] || '', 40)
		if (primaryCat)
			metaBadges.push(primaryCat)

		const suffix = metaBadges.length > 0 ? ` — ${metaBadges.join(' · ')}` : ''
		lines.push(`${i + 1}. [${safeLabel}](${safeUrl})${suffix}`)
		const noteExcerpt = normPath ? notesMap.get(normPath) : undefined
		if (noteExcerpt)
			lines.push(`   > 笔记：${noteExcerpt}`)
	}

	return {
		markdown: `${lines.join('\n')}\n`,
		count: bounded.length,
		totalCount,
		truncated,
		filename: READING_LIST_FILENAME,
	}
}
