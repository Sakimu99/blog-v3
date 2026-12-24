import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import { clampProgressPct, normalizeHistoryPath } from '~~/shared/utils/reading-history'
import { getZonedParts } from '~~/shared/utils/time'
import { COMPLETED_PROGRESS_THRESHOLD } from './readingDigest'

export const DEFAULT_READING_HEATMAP_DAYS = 28
export const MAX_READING_HEATMAP_DAYS = 366

const MS_PER_DAY = 86_400_000
const MAX_VALID_DATE_MS = 8.64e15
const DEFAULT_FALLBACK_TZ = 'Asia/Shanghai'

export type ReadingHeatmapLevel = 0 | 1 | 2 | 3 | 4

export interface ReadingHeatmapCell {
	dateKey: string
	shortLabel: string
	count: number
	finishedCount: number
	level: ReadingHeatmapLevel
	isToday: boolean
}

export interface ReadingStreakHeatmapOptions {
	nowMs?: number
	days?: number
	timeZone?: string
}

export interface ReadingStreakHeatmapSummary {
	days: number
	cells: ReadingHeatmapCell[]
	totalReadsInWindow: number
	activeDaysLast7: number
	activeDaysLast28: number
	currentStreakDays: number
	longestStreakDays: number
	finishedLast28: number
	activeRatePct: number
}

function pad2(n: number): string {
	return String(n).padStart(2, '0')
}

function resolveSafeZonedDayIndex(timestampMs: number, timeZone?: string): number | null {
	if (!Number.isFinite(timestampMs) || timestampMs <= 0 || timestampMs > MAX_VALID_DATE_MS)
		return null
	const date = new Date(timestampMs)
	if (Number.isNaN(date.getTime()))
		return null
	try {
		const parts = getZonedParts(date, timeZone)
		return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY)
	}
	catch {
		try {
			const parts = getZonedParts(date, DEFAULT_FALLBACK_TZ)
			return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY)
		}
		catch {
			return null
		}
	}
}

function formatDayIndex(dayIndex: number): { dateKey: string, shortLabel: string } {
	const d = new Date(dayIndex * MS_PER_DAY)
	const year = d.getUTCFullYear()
	const month = pad2(d.getUTCMonth() + 1)
	const day = pad2(d.getUTCDate())
	return {
		dateKey: `${year}-${month}-${day}`,
		shortLabel: `${month}-${day}`,
	}
}

export function mapReadingCountToLevel(count: number): ReadingHeatmapLevel {
	if (!Number.isFinite(count) || count <= 0)
		return 0
	if (count === 1)
		return 1
	if (count === 2)
		return 2
	if (count === 3)
		return 3
	return 4
}

export function formatReadingHeatmapCellLabel(
	cell: Pick<ReadingHeatmapCell, 'dateKey' | 'count' | 'finishedCount'>,
): string {
	if (cell.count <= 0)
		return `${cell.dateKey}：暂无阅读记录`
	if (cell.finishedCount > 0)
		return `${cell.dateKey}：阅读 ${cell.count} 篇（完读 ${cell.finishedCount} 篇）`
	return `${cell.dateKey}：阅读 ${cell.count} 篇`
}

export function computeReadingStreakHeatmap(
	readingHistory: readonly ReadingHistoryEntry[] | null | undefined,
	options: ReadingStreakHeatmapOptions = {},
): ReadingStreakHeatmapSummary {
	const rawDays = options.days
	const days = typeof rawDays === 'number' && Number.isFinite(rawDays) && rawDays >= 1
		? Math.min(MAX_READING_HEATMAP_DAYS, Math.trunc(rawDays))
		: DEFAULT_READING_HEATMAP_DAYS

	const rawNow = options.nowMs
	const safeNowMs = typeof rawNow === 'number' && Number.isFinite(rawNow) && rawNow > 0 && rawNow <= MAX_VALID_DATE_MS
		? Math.trunc(rawNow)
		: Date.now()

	const todayDayIndex = resolveSafeZonedDayIndex(safeNowMs, options.timeZone)
		?? Math.floor(Date.UTC(2026, 0, 1) / MS_PER_DAY)
	const windowStartDayIndex = todayDayIndex - (days - 1)

	// 按规范化路径去重，保留最新有效 visitedAt（同一路径避免重复计数）
	const dedupByPath = new Map<string, { visitedAt: number, progressPct: number }>()
	if (Array.isArray(readingHistory)) {
		for (const rawEntry of readingHistory) {
			if (!rawEntry || typeof rawEntry !== 'object')
				continue
			const path = normalizeHistoryPath(rawEntry.path)
			if (!path)
				continue
			const visitedAt = rawEntry.visitedAt
			if (typeof visitedAt !== 'number' || !Number.isFinite(visitedAt) || visitedAt <= 0 || visitedAt > MAX_VALID_DATE_MS)
				continue
			const progressPct = clampProgressPct(rawEntry.progressPct)
			const prev = dedupByPath.get(path)
			if (!prev || visitedAt > prev.visitedAt || (visitedAt === prev.visitedAt && progressPct > prev.progressPct)) {
				dedupByPath.set(path, { visitedAt: Math.trunc(visitedAt), progressPct })
			}
		}
	}

	const dayBuckets = new Map<number, { count: number, finishedCount: number }>()
	for (const entry of dedupByPath.values()) {
		const dayIdx = resolveSafeZonedDayIndex(entry.visitedAt, options.timeZone)
		if (dayIdx === null || dayIdx < windowStartDayIndex || dayIdx > todayDayIndex)
			continue
		const bucket = dayBuckets.get(dayIdx) ?? { count: 0, finishedCount: 0 }
		bucket.count += 1
		if (entry.progressPct >= COMPLETED_PROGRESS_THRESHOLD)
			bucket.finishedCount += 1
		dayBuckets.set(dayIdx, bucket)
	}

	const cells: ReadingHeatmapCell[] = []
	let totalReadsInWindow = 0
	let activeDaysLast28 = 0
	let activeDaysLast7 = 0
	let finishedLast28 = 0
	let longestStreakDays = 0
	let runningStreak = 0

	const last7StartIndex = Math.max(0, days - 7)

	for (let i = 0; i < days; i++) {
		const dayIdx = windowStartDayIndex + i
		const { dateKey, shortLabel } = formatDayIndex(dayIdx)
		const bucket = dayBuckets.get(dayIdx)
		const count = bucket?.count ?? 0
		const finishedCount = bucket?.finishedCount ?? 0

		totalReadsInWindow += count
		finishedLast28 += finishedCount

		if (count > 0) {
			activeDaysLast28 += 1
			if (i >= last7StartIndex)
				activeDaysLast7 += 1
			runningStreak += 1
			if (runningStreak > longestStreakDays)
				longestStreakDays = runningStreak
		}
		else {
			runningStreak = 0
		}

		cells.push({
			dateKey,
			shortLabel,
			count,
			finishedCount,
			level: mapReadingCountToLevel(count),
			isToday: i === days - 1,
		})
	}

	// 当前连击：支持今日已读或昨日续连逻辑
	let currentStreakDays = 0
	const lastCell = cells[cells.length - 1]
	const prevCell = cells.length >= 2 ? cells[cells.length - 2] : undefined
	let cursor = -1
	if (lastCell && lastCell.count > 0)
		cursor = cells.length - 1
	else if (prevCell && prevCell.count > 0)
		cursor = cells.length - 2

	while (cursor >= 0 && cells[cursor]!.count > 0) {
		currentStreakDays += 1
		cursor -= 1
	}

	const activeRatePct = days > 0 ? Math.round((activeDaysLast28 / days) * 100) : 0

	return {
		days,
		cells,
		totalReadsInWindow,
		activeDaysLast7,
		activeDaysLast28,
		currentStreakDays,
		longestStreakDays,
		finishedLast28,
		activeRatePct,
	}
}
