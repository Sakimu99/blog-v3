import type { BookmarkEntry } from '~~/shared/utils/bookmarks'
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ReadingNoteEntry } from '~~/shared/utils/reading-notes'
import type { ReadingDigestArticle } from './readingDigest'
import { clampProgressPct, normalizeHistoryPath } from '~~/shared/utils/reading-history'
import { normalizeNotePath } from '~~/shared/utils/reading-notes'
import {
	buildHistoryProgressMap,
	COMPLETED_PROGRESS_THRESHOLD,
	resolveArticleReadingMinutes,
} from './readingDigest'

export const INSIGHTS_TOP_TAGS_LIMIT = 5
export const REMAINING_DONE_PROGRESS_PCT = 98

export interface ArchiveYearBucket {
	year: string
	count: number
	minutes: number
	sharePct: number
	barPct: number
}

export interface ArchiveTagBucket {
	tag: string
	count: number
	sharePct: number
	barPct: number
}

export interface ArchiveInsightsOptions {
	bookmarks?: readonly BookmarkEntry[]
	readingHistory?: readonly ReadingHistoryEntry[]
	notesEntries?: readonly ReadingNoteEntry[]
	topTagsLimit?: number
}

export interface ArchiveInsightsSummary {
	totalArticles: number
	totalMinutes: number
	avgMinutes: number
	finishedCount: number
	readingCount: number
	unreadCount: number
	bookmarkedCount: number
	notedCount: number
	completionPct: number
	readMinutes: number
	remainingMinutes: number
	years: ArchiveYearBucket[]
	topTags: ArchiveTagBucket[]
}

const fourDigitYearRe = /^(\d{4})\b/

function extractPublishYear(rawDate?: string): string {
	if (typeof rawDate === 'string') {
		const trimmed = rawDate.trim()
		const direct = fourDigitYearRe.exec(trimmed)
		if (direct?.[1])
			return direct[1]
		const parsed = Date.parse(trimmed)
		if (Number.isFinite(parsed)) {
			const y = new Date(parsed).getUTCFullYear()
			if (y >= 1970 && y <= 9999)
				return String(y)
		}
	}
	return '未标注'
}

export function estimateRemainingMinutes(totalMinutes: number, progressPercent: number): number {
	if (typeof totalMinutes !== 'number' || !Number.isFinite(totalMinutes) || totalMinutes <= 0)
		return 0
	const clampedPct = clampProgressPct(progressPercent)
	if (clampedPct >= REMAINING_DONE_PROGRESS_PCT)
		return 0
	const remaining = Math.ceil(totalMinutes * (1 - clampedPct / 100))
	return Math.max(1, remaining)
}

export function formatRemainingReadingLabel(totalMinutes: number, progressPercent: number): string {
	if (typeof totalMinutes !== 'number' || !Number.isFinite(totalMinutes) || totalMinutes <= 0)
		return ''
	const remaining = estimateRemainingMinutes(totalMinutes, progressPercent)
	if (remaining === 0)
		return '已读完'
	return `剩余约 ${remaining} 分钟`
}

export function computeArchiveInsights(
	articles: readonly ReadingDigestArticle[],
	options: ArchiveInsightsOptions = {},
): ArchiveInsightsSummary {
	const safeArticles = Array.isArray(articles) ? articles : []
	const totalArticles = safeArticles.length

	if (totalArticles === 0) {
		return {
			totalArticles: 0,
			totalMinutes: 0,
			avgMinutes: 0,
			finishedCount: 0,
			readingCount: 0,
			unreadCount: 0,
			bookmarkedCount: 0,
			notedCount: 0,
			completionPct: 0,
			readMinutes: 0,
			remainingMinutes: 0,
			years: [],
			topTags: [],
		}
	}

	const bookmarkedSet = new Set<string>()
	for (const entry of options.bookmarks ?? []) {
		const norm = normalizeHistoryPath(entry?.path)
		if (norm)
			bookmarkedSet.add(norm)
	}

	const historyMap = buildHistoryProgressMap(options.readingHistory ?? [])

	const notedSet = new Set<string>()
	for (const entry of options.notesEntries ?? []) {
		const norm = normalizeNotePath(entry?.path)
		if (norm && typeof entry?.content === 'string' && entry.content.trim())
			notedSet.add(norm)
	}

	const yearMap = new Map<string, { count: number, minutes: number }>()
	const tagMap = new Map<string, number>()

	let totalMinutes = 0
	let finishedCount = 0
	let readingCount = 0
	let unreadCount = 0
	let bookmarkedCount = 0
	let notedCount = 0
	let readMinutes = 0

	for (const article of safeArticles) {
		const minutes = Math.max(0, resolveArticleReadingMinutes(article))
		totalMinutes += minutes

		const yearKey = extractPublishYear(article.date)
		const yearBucket = yearMap.get(yearKey) ?? { count: 0, minutes: 0 }
		yearBucket.count += 1
		yearBucket.minutes += minutes
		yearMap.set(yearKey, yearBucket)

		if (Array.isArray(article.tags)) {
			const seenTags = new Set<string>()
			for (const rawTag of article.tags) {
				if (typeof rawTag !== 'string')
					continue
				const trimmed = rawTag.trim()
				if (!trimmed || seenTags.has(trimmed))
					continue
				seenTags.add(trimmed)
				tagMap.set(trimmed, (tagMap.get(trimmed) ?? 0) + 1)
			}
		}

		const normPath = normalizeHistoryPath(article.path)
		const progress = normPath ? historyMap.get(normPath) : undefined
		if (progress !== undefined && progress >= COMPLETED_PROGRESS_THRESHOLD) {
			finishedCount += 1
			readMinutes += minutes
		}
		else if (progress !== undefined) {
			readingCount += 1
			readMinutes += Math.min(minutes, Math.round((minutes * progress) / 100))
		}
		else {
			unreadCount += 1
		}

		if (normPath && bookmarkedSet.has(normPath))
			bookmarkedCount += 1
		if (normPath && notedSet.has(normPath))
			notedCount += 1
	}

	const maxYearCount = Math.max(1, ...Array.from(yearMap.values(), item => item.count))
	const years: ArchiveYearBucket[] = Array.from(yearMap.entries())
		.sort(([a], [b]) => {
			if (a === '未标注')
				return 1
			if (b === '未标注')
				return -1
			return Number(b) - Number(a)
		})
		.map(([year, bucket]) => ({
			year,
			count: bucket.count,
			minutes: bucket.minutes,
			sharePct: Math.round((bucket.count / totalArticles) * 100),
			barPct: Math.max(6, Math.round((bucket.count / maxYearCount) * 100)),
		}))

	const rawLimit = options.topTagsLimit
	const topTagsLimit = typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit > 0
		? Math.min(20, Math.trunc(rawLimit))
		: INSIGHTS_TOP_TAGS_LIMIT

	const sortedTags = Array.from(tagMap.entries())
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
		.slice(0, topTagsLimit)
	const maxTagCount = Math.max(1, ...sortedTags.map(item => item[1]))
	const topTags: ArchiveTagBucket[] = sortedTags.map(([tag, count]) => ({
		tag,
		count,
		sharePct: Math.round((count / totalArticles) * 100),
		barPct: Math.max(8, Math.round((count / maxTagCount) * 100)),
	}))

	const avgMinutes = Number((totalMinutes / totalArticles).toFixed(1))
	const completionPct = Math.round((finishedCount / totalArticles) * 100)
	const remainingMinutes = Math.max(0, totalMinutes - readMinutes)

	return {
		totalArticles,
		totalMinutes,
		avgMinutes,
		finishedCount,
		readingCount,
		unreadCount,
		bookmarkedCount,
		notedCount,
		completionPct,
		readMinutes,
		remainingMinutes,
		years,
		topTags,
	}
}
