import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ReadingDigestArticle } from './readingDigest'
import { normalizeArchiveToken } from '~~/shared/utils/archive-filter'
import { normalizeHistoryPath } from '~~/shared/utils/reading-history'
import { buildHistoryProgressMap, COMPLETED_PROGRESS_THRESHOLD } from './readingDigest'

export const DEFAULT_MAX_TAG_PAIRS = 12
export const MIN_TAG_COOCCURRENCE_COUNT = 2

export interface TagCooccurrencePair {
	pairKey: string
	tagA: string
	tagB: string
	pairCount: number
	tagACount: number
	tagBCount: number
	jaccardPct: number
	finishedCount: number
	unreadCount: number
	barPct: number
}

export interface TagCooccurrenceOptions {
	readingHistory?: readonly ReadingHistoryEntry[]
	maxPairs?: number
	minPairCount?: number
}

export interface TagCooccurrenceResult {
	totalArticles: number
	totalEligiblePairs: number
	minPairCount: number
	pairs: TagCooccurrencePair[]
}

interface PairAccumulator {
	pairKey: string
	keyA: string
	keyB: string
	pairCount: number
	finishedCount: number
}

export function isTagPairSelected(
	selectedTags: readonly string[],
	tagA: string,
	tagB: string,
): boolean {
	if (selectedTags.length !== 2)
		return false
	const normA = normalizeArchiveToken(tagA)?.toLowerCase()
	const normB = normalizeArchiveToken(tagB)?.toLowerCase()
	if (!normA || !normB || normA === normB)
		return false
	const selectedSet = new Set(
		selectedTags
			.map(tag => normalizeArchiveToken(tag)?.toLowerCase())
			.filter((val): val is string => Boolean(val)),
	)
	return selectedSet.size === 2 && selectedSet.has(normA) && selectedSet.has(normB)
}

/**
 * 计算文章库中的标签共现主题桥接（默认仅保留 pairCount >= 2 的跨篇桥接，按共现次数、Jaccard 相似度与规范键确定性降序）。
 */
export function computeTagCooccurrencePairs(
	articles: readonly ReadingDigestArticle[],
	options: TagCooccurrenceOptions = {},
): TagCooccurrenceResult {
	const list = Array.isArray(articles) ? articles : []
	const maxPairs = typeof options.maxPairs === 'number' && Number.isFinite(options.maxPairs) && options.maxPairs >= 1
		? Math.min(50, Math.trunc(options.maxPairs))
		: DEFAULT_MAX_TAG_PAIRS
	const minPairCount = typeof options.minPairCount === 'number' && Number.isFinite(options.minPairCount) && options.minPairCount >= 1
		? Math.trunc(options.minPairCount)
		: MIN_TAG_COOCCURRENCE_COUNT

	const historyMap = buildHistoryProgressMap(options.readingHistory ?? [])
	const displayByLower = new Map<string, string>()
	const tagCountMap = new Map<string, number>()
	const pairMap = new Map<string, PairAccumulator>()

	for (const article of list) {
		if (!article || typeof article !== 'object')
			continue
		const rawTags = Array.isArray(article.tags) ? article.tags : []
		const uniqueKeys: string[] = []
		const seenInArticle = new Set<string>()

		for (const rawTag of rawTags) {
			const cleaned = normalizeArchiveToken(rawTag)
			if (!cleaned)
				continue
			const lower = cleaned.toLowerCase()
			if (!displayByLower.has(lower))
				displayByLower.set(lower, cleaned)
			if (seenInArticle.has(lower))
				continue
			seenInArticle.add(lower)
			uniqueKeys.push(lower)
			tagCountMap.set(lower, (tagCountMap.get(lower) ?? 0) + 1)
		}

		if (uniqueKeys.length < 2)
			continue

		const normPath = normalizeHistoryPath(article.path)
		const progress = normPath ? (historyMap.get(normPath) ?? 0) : 0
		const isFinished = progress >= COMPLETED_PROGRESS_THRESHOLD

		uniqueKeys.sort((a, b) => {
			const labelA = displayByLower.get(a) ?? a
			const labelB = displayByLower.get(b) ?? b
			return labelA.localeCompare(labelB, 'zh-CN') || a.localeCompare(b)
		})

		for (let i = 0; i < uniqueKeys.length; i += 1) {
			for (let j = i + 1; j < uniqueKeys.length; j += 1) {
				const keyA = uniqueKeys[i]!
				const keyB = uniqueKeys[j]!
				const pairKey = `${keyA}||${keyB}`
				let acc = pairMap.get(pairKey)
				if (!acc) {
					acc = {
						pairKey,
						keyA,
						keyB,
						pairCount: 0,
						finishedCount: 0,
					}
					pairMap.set(pairKey, acc)
				}
				acc.pairCount += 1
				if (isFinished)
					acc.finishedCount += 1
			}
		}
	}

	const eligible: TagCooccurrencePair[] = []
	for (const acc of pairMap.values()) {
		if (acc.pairCount < minPairCount)
			continue
		const tagA = displayByLower.get(acc.keyA) ?? acc.keyA
		const tagB = displayByLower.get(acc.keyB) ?? acc.keyB
		const tagACount = tagCountMap.get(acc.keyA) ?? acc.pairCount
		const tagBCount = tagCountMap.get(acc.keyB) ?? acc.pairCount
		const unionCount = tagACount + tagBCount - acc.pairCount
		const jaccardPct = unionCount > 0
			? Math.min(100, Math.max(0, Math.round((acc.pairCount / unionCount) * 100)))
			: 0
		const unreadCount = Math.max(0, acc.pairCount - acc.finishedCount)
		eligible.push({
			pairKey: acc.pairKey,
			tagA,
			tagB,
			pairCount: acc.pairCount,
			tagACount,
			tagBCount,
			jaccardPct,
			finishedCount: acc.finishedCount,
			unreadCount,
			barPct: 0,
		})
	}

	eligible.sort((a, b) =>
		b.pairCount - a.pairCount
		|| b.jaccardPct - a.jaccardPct
		|| a.tagA.localeCompare(b.tagA, 'zh-CN')
		|| a.tagB.localeCompare(b.tagB, 'zh-CN')
		|| a.pairKey.localeCompare(b.pairKey),
	)

	const topPairs = eligible.slice(0, maxPairs)
	const maxCount = topPairs.reduce((max, item) => Math.max(max, item.pairCount), 0)
	for (const item of topPairs) {
		item.barPct = maxCount > 0 ? Math.max(12, Math.round((item.pairCount / maxCount) * 100)) : 0
	}

	return {
		totalArticles: list.length,
		totalEligiblePairs: eligible.length,
		minPairCount,
		pairs: topPairs,
	}
}
