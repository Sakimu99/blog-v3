import type { BookmarkEntry } from '~~/shared/utils/bookmarks'
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ReadingNoteEntry } from '~~/shared/utils/reading-notes'
import type { ReadingDigestArticle } from './readingDigest'
import { clampProgressPct, normalizeHistoryPath } from '~~/shared/utils/reading-history'
import { normalizeNotePath } from '~~/shared/utils/reading-notes'
import { COMPLETED_PROGRESS_THRESHOLD, resolveArticleReadingMinutes } from './readingDigest'

export const DEFAULT_NEXT_READING_LIMIT = 5
export const IN_PROGRESS_MIN_PCT = 5
export const IN_PROGRESS_MAX_PCT = 94

export type NextReadingReasonCode = 'continue' | 'bookmarked' | 'tag-affinity'

export interface NextReadingRecommendation {
	path: string
	title: string
	minutes: number
	reasonCode: NextReadingReasonCode
	reasonLabel: string
	matchedTags: string[]
	progressPct: number | null
}

export interface NextReadingQueueOptions {
	bookmarks?: readonly BookmarkEntry[]
	readingHistory?: readonly ReadingHistoryEntry[]
	notesEntries?: readonly ReadingNoteEntry[]
	limit?: number
}

export interface ArchiveYearFacet {
	year: string
	count: number
}

const strictYearRe = /^(?:19|20)\d{2}$/
const prefixYearRe = /^((?:19|20)\d{2})\b/

export function normalizeArchiveYearParam(raw: unknown): string | undefined {
	const value = Array.isArray(raw) ? raw[0] : raw
	if (typeof value !== 'string')
		return undefined
	const trimmed = value.trim()
	return strictYearRe.test(trimmed) ? trimmed : undefined
}

export function extractArticleYearKey(rawDate?: string): string | undefined {
	if (typeof rawDate !== 'string')
		return undefined
	const trimmed = rawDate.trim()
	const direct = prefixYearRe.exec(trimmed)
	if (direct?.[1])
		return direct[1]
	const parsed = Date.parse(trimmed)
	if (Number.isFinite(parsed)) {
		const yearStr = String(new Date(parsed).getUTCFullYear())
		if (strictYearRe.test(yearStr))
			return yearStr
	}
	return undefined
}

export function extractArchiveYearFacets(articles: readonly ReadingDigestArticle[]): ArchiveYearFacet[] {
	const counts = new Map<string, number>()
	for (const article of articles ?? []) {
		const year = extractArticleYearKey(article?.date)
		if (!year)
			continue
		counts.set(year, (counts.get(year) ?? 0) + 1)
	}
	return Array.from(counts.entries())
		.map(([year, count]) => ({ year, count }))
		.sort((a, b) => Number(b.year) - Number(a.year))
}

export function filterArticlesByYear<T extends ReadingDigestArticle>(
	articles: readonly T[],
	year?: string,
): T[] {
	const targetYear = normalizeArchiveYearParam(year)
	if (!targetYear)
		return [...articles]
	return articles.filter(article => extractArticleYearKey(article.date) === targetYear)
}

function normalizeTagList(tags?: readonly string[]): string[] {
	if (!Array.isArray(tags))
		return []
	const seen = new Set<string>()
	const out: string[] = []
	for (const raw of tags) {
		if (typeof raw !== 'string')
			continue
		const trimmed = raw.trim()
		if (!trimmed)
			continue
		const lower = trimmed.toLowerCase()
		if (seen.has(lower))
			continue
		seen.add(lower)
		out.push(trimmed)
	}
	return out
}

function dateSortScore(rawDate?: string): number {
	if (typeof rawDate !== 'string' || !rawDate.trim())
		return 0
	const ts = Date.parse(rawDate)
	return Number.isFinite(ts) ? ts : 0
}

export function buildNextReadingQueue(
	articles: readonly ReadingDigestArticle[],
	options: NextReadingQueueOptions = {},
): NextReadingRecommendation[] {
	const safeArticles = Array.isArray(articles) ? articles : []
	if (safeArticles.length === 0)
		return []

	const rawLimit = options.limit
	const limit = typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit > 0
		? Math.min(20, Math.trunc(rawLimit))
		: DEFAULT_NEXT_READING_LIMIT

	const articleByPath = new Map<string, ReadingDigestArticle>()
	for (const article of safeArticles) {
		const norm = normalizeHistoryPath(article?.path)
		if (norm && !articleByPath.has(norm))
			articleByPath.set(norm, article)
	}
	if (articleByPath.size === 0)
		return []

	const historyByPath = new Map<string, { progressPct: number, visitedAt: number }>()
	for (const entry of options.readingHistory ?? []) {
		const norm = normalizeHistoryPath(entry?.path)
		if (!norm)
			continue
		const pct = clampProgressPct(entry.progressPct)
		const visitedAt = typeof entry.visitedAt === 'number' && Number.isFinite(entry.visitedAt) ? entry.visitedAt : 0
		const prev = historyByPath.get(norm)
		if (!prev || visitedAt > prev.visitedAt || (visitedAt === prev.visitedAt && pct > prev.progressPct)) {
			historyByPath.set(norm, { progressPct: pct, visitedAt })
		}
	}

	const bookmarkByPath = new Map<string, number>()
	for (const entry of options.bookmarks ?? []) {
		const norm = normalizeHistoryPath(entry?.path)
		if (!norm)
			continue
		const savedAt = typeof entry.savedAt === 'number' && Number.isFinite(entry.savedAt) ? entry.savedAt : 0
		const prev = bookmarkByPath.get(norm)
		if (prev === undefined || savedAt > prev)
			bookmarkByPath.set(norm, savedAt)
	}

	const notedPaths = new Set<string>()
	for (const entry of options.notesEntries ?? []) {
		const norm = normalizeNotePath(entry?.path)
		if (norm && typeof entry?.content === 'string' && entry.content.trim())
			notedPaths.add(norm)
	}

	const affinityWeights = new Map<string, number>()
	const interactedPaths = new Set<string>([
		...historyByPath.keys(),
		...bookmarkByPath.keys(),
		...notedPaths,
	])
	for (const path of interactedPaths) {
		const art = articleByPath.get(path)
		if (!art)
			continue
		const weight = (bookmarkByPath.has(path) ? 2 : 0) + (notedPaths.has(path) ? 2 : 0) + (historyByPath.has(path) ? 1 : 0)
		for (const tag of normalizeTagList(art.tags)) {
			const lower = tag.toLowerCase()
			affinityWeights.set(lower, (affinityWeights.get(lower) ?? 0) + weight)
		}
	}

	const selected: NextReadingRecommendation[] = []
	const pickedPaths = new Set<string>()

	// 1. 继续阅读中（进度 5%–94%，按最近阅读优先）
	const continueCandidates = Array.from(historyByPath.entries())
		.filter(([path, info]) =>
			articleByPath.has(path)
			&& info.progressPct >= IN_PROGRESS_MIN_PCT
			&& info.progressPct <= IN_PROGRESS_MAX_PCT,
		)
		.sort((a, b) =>
			(b[1].visitedAt - a[1].visitedAt)
			|| (b[1].progressPct - a[1].progressPct)
			|| a[0].localeCompare(b[0]),
		)

	for (const [path, info] of continueCandidates) {
		if (selected.length >= limit)
			break
		const art = articleByPath.get(path)!
		pickedPaths.add(path)
		selected.push({
			path,
			title: art.title || path,
			minutes: resolveArticleReadingMinutes(art),
			reasonCode: 'continue',
			reasonLabel: `继续阅读 · ${info.progressPct}%`,
			matchedTags: [],
			progressPct: info.progressPct,
		})
	}

	// 2. 已收藏待读（已收藏且未读完 < 95%）
	if (selected.length < limit) {
		const bookmarkCandidates = Array.from(bookmarkByPath.entries())
			.filter(([path]) => {
				if (pickedPaths.has(path) || !articleByPath.has(path))
					return false
				const hist = historyByPath.get(path)
				return !hist || hist.progressPct < COMPLETED_PROGRESS_THRESHOLD
			})
			.sort((a, b) =>
				(b[1] - a[1])
				|| (dateSortScore(articleByPath.get(b[0])?.date) - dateSortScore(articleByPath.get(a[0])?.date))
				|| a[0].localeCompare(b[0]),
			)

		for (const [path] of bookmarkCandidates) {
			if (selected.length >= limit)
				break
			const art = articleByPath.get(path)!
			const hist = historyByPath.get(path)
			pickedPaths.add(path)
			selected.push({
				path,
				title: art.title || path,
				minutes: resolveArticleReadingMinutes(art),
				reasonCode: 'bookmarked',
				reasonLabel: '已收藏待读',
				matchedTags: [],
				progressPct: hist ? hist.progressPct : null,
			})
		}
	}

	// 3. 兴趣标签匹配未读（与用户已读/已收藏/有笔记文章共享标签的未读文章）
	if (selected.length < limit && affinityWeights.size > 0) {
		const tagCandidates: Array<{
			path: string
			article: ReadingDigestArticle
			score: number
			matchedTags: string[]
		}> = []

		for (const [path, art] of articleByPath.entries()) {
			if (pickedPaths.has(path))
				continue
			const hist = historyByPath.get(path)
			if (hist && hist.progressPct >= IN_PROGRESS_MIN_PCT)
				continue

			const artTags = normalizeTagList(art.tags)
			let score = 0
			const matched: Array<{ tag: string, weight: number }> = []
			for (const tag of artTags) {
				const w = affinityWeights.get(tag.toLowerCase()) ?? 0
				if (w > 0) {
					score += w
					matched.push({ tag, weight: w })
				}
			}
			if (score > 0) {
				matched.sort((a, b) => (b.weight - a.weight) || a.tag.localeCompare(b.tag, 'zh-CN'))
				tagCandidates.push({
					path,
					article: art,
					score,
					matchedTags: matched.map(item => item.tag),
				})
			}
		}

		tagCandidates.sort((a, b) =>
			(b.score - a.score)
			|| (b.matchedTags.length - a.matchedTags.length)
			|| (dateSortScore(b.article.date) - dateSortScore(a.article.date))
			|| a.path.localeCompare(b.path),
		)

		for (const item of tagCandidates) {
			if (selected.length >= limit)
				break
			pickedPaths.add(item.path)
			selected.push({
				path: item.path,
				title: item.article.title || item.path,
				minutes: resolveArticleReadingMinutes(item.article),
				reasonCode: 'tag-affinity',
				reasonLabel: item.matchedTags[0] ? `关联标签 · #${item.matchedTags[0]}` : '关联标签',
				matchedTags: item.matchedTags,
				progressPct: null,
			})
		}
	}

	return selected
}
