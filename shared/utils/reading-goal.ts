import type { ReadingHistoryEntry } from './reading-history'
import { clampProgressPct, normalizeHistoryPath } from './reading-history'
import { getZonedParts } from './time'

export const READING_GOAL_STORAGE_KEY = 'sakimu.reader.goal.v1'
export const MIN_MONTHLY_READING_GOAL = 1
export const MAX_MONTHLY_READING_GOAL = 30
export const DEFAULT_MONTHLY_READING_GOAL = 4
export const MAX_READING_GOAL_STORAGE_BYTES = 2048
export const GOAL_COMPLETED_PROGRESS_PCT = 95

const MAX_VALID_DATE_MS = 8.64e15
const DEFAULT_GOAL_TIMEZONE = 'Asia/Shanghai'

export type MonthlyGoalPaceStatus = 'achieved' | 'ahead' | 'on_track' | 'behind'

export interface MonthlyReadingGoalOptions {
	nowMs?: number
	timeZone?: string
}

export interface MonthlyReadingGoalProgress {
	monthKey: string
	targetCount: number
	finishedCount: number
	activeReadsCount: number
	remainingCount: number
	completionPct: number
	dayOfMonth: number
	daysInMonth: number
	daysRemainingInMonth: number
	expectedByToday: number
	paceStatus: MonthlyGoalPaceStatus
	paceLabel: string
}

function pad2(n: number): string {
	return String(n).padStart(2, '0')
}

function resolveZonedDatePartsSafe(timestampMs: number, timeZone?: string) {
	if (!Number.isFinite(timestampMs) || timestampMs <= 0 || timestampMs > MAX_VALID_DATE_MS)
		return null
	const date = new Date(timestampMs)
	if (Number.isNaN(date.getTime()))
		return null
	try {
		return getZonedParts(date, timeZone ?? DEFAULT_GOAL_TIMEZONE)
	}
	catch {
		try {
			return getZonedParts(date, DEFAULT_GOAL_TIMEZONE)
		}
		catch {
			return null
		}
	}
}

export function normalizeMonthlyReadingGoal(raw: unknown): number {
	const num = typeof raw === 'number'
		? raw
		: typeof raw === 'string' && raw.trim()
			? Number(raw.trim())
			: Number.NaN
	if (!Number.isFinite(num))
		return DEFAULT_MONTHLY_READING_GOAL
	const rounded = Math.round(num)
	return Math.max(MIN_MONTHLY_READING_GOAL, Math.min(MAX_MONTHLY_READING_GOAL, rounded))
}

export function tryReadMonthlyReadingGoal(
	storage?: Pick<Storage, 'getItem'> | null,
): { ok: boolean, targetCount: number } {
	if (!storage || typeof storage.getItem !== 'function')
		return { ok: false, targetCount: DEFAULT_MONTHLY_READING_GOAL }
	try {
		const raw = storage.getItem(READING_GOAL_STORAGE_KEY)
		if (!raw)
			return { ok: true, targetCount: DEFAULT_MONTHLY_READING_GOAL }
		if (raw.length > MAX_READING_GOAL_STORAGE_BYTES)
			return { ok: true, targetCount: DEFAULT_MONTHLY_READING_GOAL }
		const trimmed = raw.trim()
		if (!trimmed)
			return { ok: true, targetCount: DEFAULT_MONTHLY_READING_GOAL }
		const parsed: unknown = JSON.parse(trimmed)
		if (typeof parsed === 'number' || typeof parsed === 'string')
			return { ok: true, targetCount: normalizeMonthlyReadingGoal(parsed) }
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			const record = parsed as { targetCount?: unknown }
			return { ok: true, targetCount: normalizeMonthlyReadingGoal(record.targetCount) }
		}
		return { ok: true, targetCount: DEFAULT_MONTHLY_READING_GOAL }
	}
	catch {
		return { ok: false, targetCount: DEFAULT_MONTHLY_READING_GOAL }
	}
}

export function writeMonthlyReadingGoal(
	targetCount: unknown,
	storage?: Pick<Storage, 'setItem'> | null,
): boolean {
	if (!storage || typeof storage.setItem !== 'function')
		return false
	try {
		const safeTarget = normalizeMonthlyReadingGoal(targetCount)
		const payload = JSON.stringify({ targetCount: safeTarget })
		if (payload.length > MAX_READING_GOAL_STORAGE_BYTES)
			return false
		storage.setItem(READING_GOAL_STORAGE_KEY, payload)
		return true
	}
	catch {
		return false
	}
}

export function computeMonthlyReadingGoalProgress(
	readingHistory: readonly ReadingHistoryEntry[] | null | undefined,
	targetCount: unknown = DEFAULT_MONTHLY_READING_GOAL,
	options: MonthlyReadingGoalOptions = {},
): MonthlyReadingGoalProgress {
	const safeTarget = normalizeMonthlyReadingGoal(targetCount)
	const rawNow = options.nowMs
	const safeNowMs = typeof rawNow === 'number' && Number.isFinite(rawNow) && rawNow > 0 && rawNow <= MAX_VALID_DATE_MS
		? Math.trunc(rawNow)
		: Date.now()

	const nowParts = resolveZonedDatePartsSafe(safeNowMs, options.timeZone) ?? {
		year: 2026,
		month: 1,
		day: 1,
		hour: 0,
		minute: 0,
		second: 0,
	}
	const year = nowParts.year
	const month = nowParts.month
	const dayOfMonth = nowParts.day
	const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
	const daysRemainingInMonth = Math.max(0, daysInMonth - dayOfMonth)
	const monthKey = `${year}-${pad2(month)}`

	// 按规范化路径去重，保留最新有效 visitedAt，防止同一篇文章重复计入月度目标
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

	let finishedCount = 0
	let activeReadsCount = 0
	for (const entry of dedupByPath.values()) {
		const parts = resolveZonedDatePartsSafe(entry.visitedAt, options.timeZone)
		if (!parts)
			continue
		if (parts.year !== year || parts.month !== month || parts.day > dayOfMonth)
			continue
		activeReadsCount += 1
		if (entry.progressPct >= GOAL_COMPLETED_PROGRESS_PCT)
			finishedCount += 1
	}

	const remainingCount = Math.max(0, safeTarget - finishedCount)
	const completionPct = Math.min(100, Math.round((finishedCount / safeTarget) * 100))
	const expectedByToday = Number(((safeTarget * dayOfMonth) / daysInMonth).toFixed(2))

	let paceStatus: MonthlyGoalPaceStatus
	let paceLabel: string
	if (finishedCount >= safeTarget) {
		paceStatus = 'achieved'
		paceLabel = '已达成目标'
	}
	else {
		const monthRatio = dayOfMonth / daysInMonth
		const goalRatio = finishedCount / safeTarget
		const delta = goalRatio - monthRatio
		if (finishedCount > 0 && delta >= 0.1) {
			paceStatus = 'ahead'
			paceLabel = '进度领先'
		}
		else if (delta >= -0.1) {
			paceStatus = 'on_track'
			paceLabel = '节奏正常'
		}
		else {
			paceStatus = 'behind'
			paceLabel = '稍落后进度'
		}
	}

	return {
		monthKey,
		targetCount: safeTarget,
		finishedCount,
		activeReadsCount,
		remainingCount,
		completionPct,
		dayOfMonth,
		daysInMonth,
		daysRemainingInMonth,
		expectedByToday,
		paceStatus,
		paceLabel,
	}
}
