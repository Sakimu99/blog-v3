import type { BookmarkEntry } from '~~/shared/utils/bookmarks'
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ReadingDigestArticle } from './readingDigest'
import { normalizeHistoryPath } from '~~/shared/utils/reading-history'
import {
	buildHistoryProgressMap,
	COMPLETED_PROGRESS_THRESHOLD,
	resolveArticleReadingMinutes,
} from './readingDigest'

export const MAX_TAG_QUERY_CHARS = 60

export type TagExplorerSortKey = 'count' | 'recent' | 'duration'

export const TAG_EXPLORER_SORT_OPTIONS: ReadonlyArray<{ readonly id: TagExplorerSortKey, readonly label: string }> = [
	{ id: 'count', label: '文章最多' },
	{ id: 'recent', label: '最近更新' },
	{ id: 'duration', label: '阅读总时长' },
]

export interface TagExplorerOptions {
	query?: string
	sortBy?: TagExplorerSortKey
	readingHistory?: readonly ReadingHistoryEntry[]
	bookmarks?: readonly BookmarkEntry[]
}

export interface TagExplorerRow {
	tag: string
	articleCount: number
	totalReadingMinutes: number
	latestDate: string
	latestTimestamp: number
	readCount: number
	completedCount: number
	bookmarkedCount: number
	coveragePct: number
	archiveHref: string
}

export interface TagExplorerSummary {
	totalTags: number
	matchedTags: number
	totalTaggedArticles: number
	rows: TagExplorerRow[]
}

const isoDatePrefixRe = /^(\d{4}-\d{2}-\d{2})/

function extractArticleDateMeta(rawDate?: string): { dateLabel: string, timestamp: number } {
	if (typeof rawDate !== 'string')
		return { dateLabel: '', timestamp: 0 }
	const trimmed = rawDate.trim()
	if (!trimmed)
		return { dateLabel: '', timestamp: 0 }
	const parsed = Date.parse(trimmed)
	const timestamp = Number.isFinite(parsed) ? parsed : 0
	const prefix = isoDatePrefixRe.exec(trimmed)
	if (prefix?.[1])
		return { dateLabel: prefix[1], timestamp }
	if (timestamp > 0) {
		const dt = new Date(timestamp)
		const yyyy = dt.getUTCFullYear()
		const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
		const dd = String(dt.getUTCDate()).padStart(2, '0')
		return { dateLabel: `${yyyy}-${mm}-${dd}`, timestamp }
	}
	return { dateLabel: '', timestamp: 0 }
}

export function normalizeTagExplorerQuery(raw?: string): string {
	if (typeof raw !== 'string')
		return ''
	return raw.trim().slice(0, MAX_TAG_QUERY_CHARS)
}

export function normalizeTagExplorerSort(raw?: string): TagExplorerSortKey {
	if (raw === 'recent' || raw === 'duration')
		return raw
	return 'count'
}

export function buildTagExplorerRows(
	articles: readonly ReadingDigestArticle[],
	options: TagExplorerOptions = {},
): TagExplorerSummary {
	const safeArticles = Array.isArray(articles) ? articles : []
	if (safeArticles.length === 0) {
		return {
			totalTags: 0,
			matchedTags: 0,
			totalTaggedArticles: 0,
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

	const buckets = new Map<string, {
		tag: string
		articleCount: number
		totalReadingMinutes: number
		latestDate: string
		latestTimestamp: number
		readCount: number
		completedCount: number
		bookmarkedCount: number
	}>()

	let totalTaggedArticles = 0

	for (const article of safeArticles) {
		if (!article || !Array.isArray(article.tags) || article.tags.length === 0)
			continue

		const seenTags = new Set<string>()
		const minutes = Math.max(0, resolveArticleReadingMinutes(article))
		const dateMeta = extractArticleDateMeta(article.updated || article.date)
		const normPath = normalizeHistoryPath(article.path)
		const progress = normPath ? historyMap.get(normPath) : undefined
		const isRead = progress !== undefined
		const isCompleted = progress !== undefined && progress >= COMPLETED_PROGRESS_THRESHOLD
		const isBookmarked = Boolean(normPath && bookmarkedSet.has(normPath))

		let articleHadTag = false
		for (const rawTag of article.tags) {
			if (typeof rawTag !== 'string')
				continue
			const tag = rawTag.trim()
			if (!tag || seenTags.has(tag))
				continue
			seenTags.add(tag)
			articleHadTag = true

			let bucket = buckets.get(tag)
			if (!bucket) {
				bucket = {
					tag,
					articleCount: 0,
					totalReadingMinutes: 0,
					latestDate: '',
					latestTimestamp: 0,
					readCount: 0,
					completedCount: 0,
					bookmarkedCount: 0,
				}
				buckets.set(tag, bucket)
			}

			bucket.articleCount += 1
			bucket.totalReadingMinutes += minutes
			if (dateMeta.timestamp > bucket.latestTimestamp || (!bucket.latestDate && dateMeta.dateLabel)) {
				bucket.latestTimestamp = dateMeta.timestamp
				bucket.latestDate = dateMeta.dateLabel
			}
			if (isRead)
				bucket.readCount += 1
			if (isCompleted)
				bucket.completedCount += 1
			if (isBookmarked)
				bucket.bookmarkedCount += 1
		}

		if (articleHadTag)
			totalTaggedArticles += 1
	}

	const queryNorm = normalizeTagExplorerQuery(options.query).toLowerCase()
	const sortBy = normalizeTagExplorerSort(options.sortBy)

	const allRows: TagExplorerRow[] = Array.from(buckets.values(), (b) => {
		const coveragePct = b.articleCount > 0
			? Math.min(100, Math.max(0, Math.round((b.readCount / b.articleCount) * 100)))
			: 0
		return {
			tag: b.tag,
			articleCount: b.articleCount,
			totalReadingMinutes: b.totalReadingMinutes,
			latestDate: b.latestDate,
			latestTimestamp: b.latestTimestamp,
			readCount: b.readCount,
			completedCount: b.completedCount,
			bookmarkedCount: b.bookmarkedCount,
			coveragePct,
			archiveHref: `/archive?tag=${encodeURIComponent(b.tag)}`,
		}
	})

	const filtered = queryNorm
		? allRows.filter(row => row.tag.toLowerCase().includes(queryNorm))
		: allRows

	filtered.sort((a, b) => {
		if (sortBy === 'recent') {
			return b.latestTimestamp - a.latestTimestamp
				|| b.articleCount - a.articleCount
				|| a.tag.localeCompare(b.tag, 'zh-CN')
		}
		if (sortBy === 'duration') {
			return b.totalReadingMinutes - a.totalReadingMinutes
				|| b.articleCount - a.articleCount
				|| b.latestTimestamp - a.latestTimestamp
				|| a.tag.localeCompare(b.tag, 'zh-CN')
		}
		return b.articleCount - a.articleCount
			|| b.totalReadingMinutes - a.totalReadingMinutes
			|| b.latestTimestamp - a.latestTimestamp
			|| a.tag.localeCompare(b.tag, 'zh-CN')
	})

	return {
		totalTags: allRows.length,
		matchedTags: filtered.length,
		totalTaggedArticles,
		rows: filtered,
	}
}
