import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import { normalizeArchiveToken } from '~~/shared/utils/archive-filter'
import { normalizeHistoryPath } from '~~/shared/utils/reading-history'
import { UNCLASSIFIED_CATEGORY_LABEL } from './categoryMastery'
import {
	buildHistoryProgressMap,
	COMPLETED_PROGRESS_THRESHOLD,
	resolveArticleReadingMinutes,
} from './readingDigest'

export interface ArticleProgressionCandidate {
	path?: string
	title?: string
	date?: string
	categories?: readonly string[]
	readingTime?: {
		words?: number
		minutes?: number
	}
}

export interface NextUnreadArticle {
	path: string
	title: string
	minutes: number
	ordinal: number
}

export interface CategoryProgressionSummary {
	category: string
	filterable: boolean
	archiveHref: string
	currentOrdinal: number
	totalArticles: number
	finishedArticles: number
	masteryPct: number
	totalMinutes: number
	remainingMinutes: number
	isMastered: boolean
	nextUnread: NextUnreadArticle | null
}

function parseDateAscKey(raw?: string): number {
	if (typeof raw !== 'string' || !raw.trim())
		return Number.MAX_SAFE_INTEGER
	const ms = Date.parse(raw)
	return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER
}

export function computeCategoryProgression(
	currentPath: string | undefined,
	articles: readonly ArticleProgressionCandidate[] | null | undefined,
	readingHistory?: readonly ReadingHistoryEntry[] | null | undefined,
): CategoryProgressionSummary | null {
	const normCurrent = normalizeHistoryPath(currentPath)
	if (!normCurrent || !Array.isArray(articles) || articles.length === 0)
		return null

	const normalizedList: Array<{
		path: string
		title: string
		dateMs: number
		category: string
		filterable: boolean
		minutes: number
	}> = []
	const seen = new Set<string>()

	for (const raw of articles) {
		const norm = normalizeHistoryPath(raw?.path)
		if (!norm || seen.has(norm))
			continue
		seen.add(norm)
		const primary = normalizeArchiveToken(raw?.categories?.[0])
		normalizedList.push({
			path: norm,
			title: (typeof raw?.title === 'string' && raw.title.trim()) ? raw.title.trim() : norm,
			dateMs: parseDateAscKey(raw?.date),
			category: primary ?? UNCLASSIFIED_CATEGORY_LABEL,
			filterable: Boolean(primary),
			minutes: Math.max(0, resolveArticleReadingMinutes(raw ?? {})),
		})
	}

	const currentItem = normalizedList.find(item => item.path === normCurrent)
	if (!currentItem)
		return null

	const siblings = normalizedList
		.filter(item => item.filterable === currentItem.filterable && item.category === currentItem.category)
		.sort((a, b) => (a.dateMs - b.dateMs) || a.path.localeCompare(b.path))

	const currentIndex = siblings.findIndex(item => item.path === normCurrent)
	if (currentIndex < 0)
		return null

	const historyMap = buildHistoryProgressMap(readingHistory ?? [])
	let finishedArticles = 0
	let totalMinutes = 0
	let readMinutes = 0

	for (const item of siblings) {
		totalMinutes += item.minutes
		const progress = historyMap.get(item.path)
		if (progress !== undefined && progress >= COMPLETED_PROGRESS_THRESHOLD) {
			finishedArticles += 1
			readMinutes += item.minutes
		}
		else if (progress !== undefined) {
			readMinutes += Math.min(item.minutes, Math.round((item.minutes * progress) / 100))
		}
	}

	const totalArticles = siblings.length
	const remainingMinutes = Math.max(0, totalMinutes - readMinutes)
	const masteryPct = totalArticles > 0 ? Math.round((finishedArticles / totalArticles) * 100) : 0

	// 优先推荐本分类中当前文章之后的下一篇未完读文章；若后面已读完则回绕寻找前面的未完读文章
	let nextUnread: NextUnreadArticle | null = null
	for (let offset = 1; offset < totalArticles; offset += 1) {
		const idx = (currentIndex + offset) % totalArticles
		const candidate = siblings[idx]!
		const progress = historyMap.get(candidate.path)
		if (progress === undefined || progress < COMPLETED_PROGRESS_THRESHOLD) {
			nextUnread = {
				path: candidate.path,
				title: candidate.title,
				minutes: candidate.minutes,
				ordinal: idx + 1,
			}
			break
		}
	}

	return {
		category: currentItem.category,
		filterable: currentItem.filterable,
		archiveHref: currentItem.filterable
			? `/archive?category=${encodeURIComponent(currentItem.category)}`
			: '/archive',
		currentOrdinal: currentIndex + 1,
		totalArticles,
		finishedArticles,
		masteryPct,
		totalMinutes,
		remainingMinutes,
		isMastered: finishedArticles === totalArticles,
		nextUnread,
	}
}
