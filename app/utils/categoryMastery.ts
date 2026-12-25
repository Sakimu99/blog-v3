import type { BookmarkEntry } from '~~/shared/utils/bookmarks'
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ReadingNoteEntry } from '~~/shared/utils/reading-notes'
import type { ReadingDigestArticle } from './readingDigest'
import { normalizeArchiveToken } from '~~/shared/utils/archive-filter'
import { normalizeHistoryPath } from '~~/shared/utils/reading-history'
import { normalizeNotePath } from '~~/shared/utils/reading-notes'
import {
	buildHistoryProgressMap,
	COMPLETED_PROGRESS_THRESHOLD,
	resolveArticleReadingMinutes,
} from './readingDigest'

export const UNCLASSIFIED_CATEGORY_LABEL = '未分类'

export interface CategoryMasteryRow {
	category: string
	filterable: boolean
	totalArticles: number
	finishedArticles: number
	inProgressArticles: number
	unreadArticles: number
	bookmarkedArticles: number
	notedArticles: number
	totalMinutes: number
	readMinutes: number
	remainingMinutes: number
	masteryPct: number
}

export interface CategoryMasteryOptions {
	readingHistory?: readonly ReadingHistoryEntry[]
	bookmarks?: readonly BookmarkEntry[]
	notesEntries?: readonly ReadingNoteEntry[]
}

export interface CategoryMasteryMatrix {
	totalArticles: number
	totalCategories: number
	totalMinutes: number
	readMinutes: number
	remainingMinutes: number
	overallMasteryPct: number
	rows: CategoryMasteryRow[]
}

interface CategoryAccumulator {
	category: string
	filterable: boolean
	totalArticles: number
	finishedArticles: number
	inProgressArticles: number
	unreadArticles: number
	bookmarkedArticles: number
	notedArticles: number
	totalMinutes: number
	readMinutes: number
}

export function computeCategoryMasteryMatrix(
	articles: readonly ReadingDigestArticle[] | null | undefined,
	options: CategoryMasteryOptions = {},
): CategoryMasteryMatrix {
	const safeArticles = Array.isArray(articles) ? articles : []
	if (safeArticles.length === 0) {
		return {
			totalArticles: 0,
			totalCategories: 0,
			totalMinutes: 0,
			readMinutes: 0,
			remainingMinutes: 0,
			overallMasteryPct: 0,
			rows: [],
		}
	}

	const historyMap = buildHistoryProgressMap(options.readingHistory ?? [])

	const bookmarkedSet = new Set<string>()
	for (const entry of options.bookmarks ?? []) {
		const norm = normalizeHistoryPath(entry?.path)
		if (norm)
			bookmarkedSet.add(norm)
	}

	const notedSet = new Set<string>()
	for (const entry of options.notesEntries ?? []) {
		const norm = normalizeNotePath(entry?.path)
		if (norm && typeof entry?.content === 'string' && entry.content.trim())
			notedSet.add(norm)
	}

	const buckets = new Map<string, CategoryAccumulator>()
	let totalMinutes = 0
	let totalReadMinutes = 0
	let totalFinished = 0

	for (const article of safeArticles) {
		const primary = normalizeArchiveToken(article?.categories?.[0])
		const category = primary ?? UNCLASSIFIED_CATEGORY_LABEL
		const filterable = Boolean(primary)
		const bucketKey = `${filterable ? '1' : '0'}:${category}`

		let bucket = buckets.get(bucketKey)
		if (!bucket) {
			bucket = {
				category,
				filterable,
				totalArticles: 0,
				finishedArticles: 0,
				inProgressArticles: 0,
				unreadArticles: 0,
				bookmarkedArticles: 0,
				notedArticles: 0,
				totalMinutes: 0,
				readMinutes: 0,
			}
			buckets.set(bucketKey, bucket)
		}

		const minutes = Math.max(0, resolveArticleReadingMinutes(article))
		bucket.totalArticles += 1
		bucket.totalMinutes += minutes
		totalMinutes += minutes

		const normPath = normalizeHistoryPath(article?.path)
		const progress = normPath ? historyMap.get(normPath) : undefined
		let articleReadMinutes = 0

		if (progress !== undefined && progress >= COMPLETED_PROGRESS_THRESHOLD) {
			bucket.finishedArticles += 1
			totalFinished += 1
			articleReadMinutes = minutes
		}
		else if (progress !== undefined) {
			bucket.inProgressArticles += 1
			articleReadMinutes = Math.min(minutes, Math.round((minutes * progress) / 100))
		}
		else {
			bucket.unreadArticles += 1
		}

		bucket.readMinutes += articleReadMinutes
		totalReadMinutes += articleReadMinutes

		if (normPath && bookmarkedSet.has(normPath))
			bucket.bookmarkedArticles += 1
		if (normPath && notedSet.has(normPath))
			bucket.notedArticles += 1
	}

	const rows: CategoryMasteryRow[] = Array.from(buckets.values(), (bucket) => {
		const remainingMinutes = Math.max(0, bucket.totalMinutes - bucket.readMinutes)
		const masteryPct = bucket.totalArticles > 0
			? Math.round((bucket.finishedArticles / bucket.totalArticles) * 100)
			: 0
		return {
			category: bucket.category,
			filterable: bucket.filterable,
			totalArticles: bucket.totalArticles,
			finishedArticles: bucket.finishedArticles,
			inProgressArticles: bucket.inProgressArticles,
			unreadArticles: bucket.unreadArticles,
			bookmarkedArticles: bucket.bookmarkedArticles,
			notedArticles: bucket.notedArticles,
			totalMinutes: bucket.totalMinutes,
			readMinutes: bucket.readMinutes,
			remainingMinutes,
			masteryPct,
		}
	}).sort((a, b) => {
		if (a.filterable !== b.filterable)
			return a.filterable ? -1 : 1
		if (b.totalArticles !== a.totalArticles)
			return b.totalArticles - a.totalArticles
		if (b.masteryPct !== a.masteryPct)
			return b.masteryPct - a.masteryPct
		return a.category.localeCompare(b.category, 'zh-CN')
	})

	const totalArticles = safeArticles.length
	const remainingMinutes = Math.max(0, totalMinutes - totalReadMinutes)
	const overallMasteryPct = totalArticles > 0
		? Math.round((totalFinished / totalArticles) * 100)
		: 0

	return {
		totalArticles,
		totalCategories: rows.length,
		totalMinutes,
		readMinutes: totalReadMinutes,
		remainingMinutes,
		overallMasteryPct,
		rows,
	}
}
