export const READING_HISTORY_STORAGE_KEY = 'sakimu.reader.history'
export const MAX_READING_HISTORY = 20
export const MAX_HISTORY_PATH_LENGTH = 200
export const MAX_HISTORY_TITLE_LENGTH = 160

export interface ReadingHistoryEntry {
	path: string
	title: string
	progressPct: number
	visitedAt: number
}

const anyWhitespaceRe = /\s/
const whitespaceRe = /\s+/g
const trailingSlashRe = /\/+$/

function hasControlChars(input: string): boolean {
	for (let i = 0; i < input.length; i++) {
		const code = input.charCodeAt(i)
		if ((code >= 0 && code <= 0x1F) || code === 0x7F)
			return true
	}
	return false
}

function stripControlChars(input: string): string {
	let out = ''
	for (let i = 0; i < input.length; i++) {
		const code = input.charCodeAt(i)
		if ((code >= 0 && code <= 0x1F) || code === 0x7F)
			out += ' '
		else
			out += input[i]
	}
	return out
}

export function normalizeHistoryPath(raw: unknown): string | null {
	if (typeof raw !== 'string')
		return null
	const trimmed = raw.trim()
	if (!trimmed || trimmed.length > MAX_HISTORY_PATH_LENGTH)
		return null
	if (hasControlChars(trimmed) || anyWhitespaceRe.test(trimmed))
		return null
	if (!trimmed.startsWith('/') || trimmed.startsWith('//'))
		return null
	if (trimmed.includes('\\') || trimmed.includes('?') || trimmed.includes('#') || trimmed.includes(':'))
		return null
	const segments = trimmed.split('/')
	if (segments.includes('..') || segments.includes('.'))
		return null
	const normalized = trimmed.length > 1 ? trimmed.replace(trailingSlashRe, '') : trimmed
	return normalized || null
}

export function sanitizeHistoryTitle(raw: unknown): string {
	if (typeof raw !== 'string')
		return ''
	return stripControlChars(raw)
		.replace(whitespaceRe, ' ')
		.trim()
		.slice(0, MAX_HISTORY_TITLE_LENGTH)
}

export function clampProgressPct(raw: unknown): number {
	const num = typeof raw === 'number' ? raw : Number(raw)
	if (!Number.isFinite(num))
		return 0
	return Math.max(0, Math.min(100, Math.round(num)))
}

export function sanitizeReadingHistoryList(raw: unknown): ReadingHistoryEntry[] {
	if (!Array.isArray(raw))
		return []

	const dedup = new Map<string, ReadingHistoryEntry>()
	for (const item of raw) {
		if (!item || typeof item !== 'object')
			continue
		const record = item as {
			path?: unknown
			title?: unknown
			progressPct?: unknown
			visitedAt?: unknown
		}
		const path = normalizeHistoryPath(record.path)
		if (!path)
			continue
		const title = sanitizeHistoryTitle(record.title)
		const progressPct = clampProgressPct(record.progressPct)
		const visitedAt = typeof record.visitedAt === 'number' && Number.isFinite(record.visitedAt) && record.visitedAt >= 0
			? Math.trunc(record.visitedAt)
			: 0
		const existing = dedup.get(path)
		if (!existing || visitedAt > existing.visitedAt || (visitedAt === existing.visitedAt && progressPct > existing.progressPct)) {
			dedup.set(path, { path, title, progressPct, visitedAt })
		}
	}

	return [...dedup.values()]
		.sort((a, b) => (b.visitedAt - a.visitedAt) || a.path.localeCompare(b.path))
		.slice(0, MAX_READING_HISTORY)
}

export function tryReadReadingHistory(
	storage?: Pick<Storage, 'getItem'> | null,
): { ok: boolean, entries: ReadingHistoryEntry[] } {
	if (!storage || typeof storage.getItem !== 'function')
		return { ok: false, entries: [] }
	try {
		const raw = storage.getItem(READING_HISTORY_STORAGE_KEY)
		if (!raw)
			return { ok: true, entries: [] }
		return { ok: true, entries: sanitizeReadingHistoryList(JSON.parse(raw)) }
	}
	catch {
		return { ok: false, entries: [] }
	}
}

export function readReadingHistory(storage?: Pick<Storage, 'getItem'> | null): ReadingHistoryEntry[] {
	return tryReadReadingHistory(storage).entries
}

export function writeReadingHistory(
	entries: readonly ReadingHistoryEntry[],
	storage?: Pick<Storage, 'setItem'> | null,
): boolean {
	if (!storage || typeof storage.setItem !== 'function')
		return false
	try {
		const safe = sanitizeReadingHistoryList(entries)
		storage.setItem(READING_HISTORY_STORAGE_KEY, JSON.stringify(safe))
		return true
	}
	catch {
		return false
	}
}

export function recordReadingHistory(
	entries: readonly ReadingHistoryEntry[],
	item: { path: unknown, title?: unknown, progressPct?: unknown, visitedAt?: number },
): ReadingHistoryEntry[] {
	const current = sanitizeReadingHistoryList(entries)
	const path = normalizeHistoryPath(item.path)
	if (!path)
		return current

	const existing = current.find(entry => entry.path === path)
	const incomingPct = clampProgressPct(item.progressPct)
	const progressPct = incomingPct === 0 && existing ? existing.progressPct : Math.max(incomingPct, existing?.progressPct ?? 0)
	const title = sanitizeHistoryTitle(item.title) || existing?.title || ''
	const visitedAt = typeof item.visitedAt === 'number' && Number.isFinite(item.visitedAt) && item.visitedAt >= 0
		? Math.trunc(item.visitedAt)
		: Date.now()

	const nextEntry: ReadingHistoryEntry = {
		path,
		title,
		progressPct,
		visitedAt,
	}
	return sanitizeReadingHistoryList([
		nextEntry,
		...current.filter(entry => entry.path !== path),
	])
}

export function formatReadingProgressLabel(progressPct: unknown): string {
	const pct = clampProgressPct(progressPct)
	if (pct >= 95)
		return '已读完'
	if (pct > 0)
		return `已读 ${pct}%`
	return '刚刚看过'
}
