export const BOOKMARKS_STORAGE_KEY = 'sakimu.reader.bookmarks'
export const MAX_BOOKMARKS = 50
export const MAX_BOOKMARK_PATH_LENGTH = 200
export const MAX_BOOKMARK_TITLE_LENGTH = 160

export interface BookmarkEntry {
	path: string
	title: string
	savedAt: number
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

export function normalizeBookmarkPath(raw: unknown): string | null {
	if (typeof raw !== 'string')
		return null
	const trimmed = raw.trim()
	if (!trimmed || trimmed.length > MAX_BOOKMARK_PATH_LENGTH)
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

export function sanitizeBookmarkTitle(raw: unknown): string {
	if (typeof raw !== 'string')
		return ''
	return stripControlChars(raw)
		.replace(whitespaceRe, ' ')
		.trim()
		.slice(0, MAX_BOOKMARK_TITLE_LENGTH)
}

export function sanitizeBookmarksList(raw: unknown): BookmarkEntry[] {
	if (!Array.isArray(raw))
		return []

	const dedup = new Map<string, BookmarkEntry>()
	for (const item of raw) {
		if (!item || typeof item !== 'object')
			continue
		const record = item as { path?: unknown, title?: unknown, savedAt?: unknown }
		const path = normalizeBookmarkPath(record.path)
		if (!path)
			continue
		const title = sanitizeBookmarkTitle(record.title)
		const savedAt = typeof record.savedAt === 'number' && Number.isFinite(record.savedAt) && record.savedAt >= 0
			? Math.trunc(record.savedAt)
			: 0
		const existing = dedup.get(path)
		if (!existing || savedAt > existing.savedAt)
			dedup.set(path, { path, title, savedAt })
	}

	return [...dedup.values()]
		.sort((a, b) => (b.savedAt - a.savedAt) || a.path.localeCompare(b.path))
		.slice(0, MAX_BOOKMARKS)
}

export function getSafeLocalStorage(): Storage | null {
	try {
		return typeof window !== 'undefined' ? window.localStorage : null
	}
	catch {
		return null
	}
}

export function tryReadBookmarks(
	storage?: Pick<Storage, 'getItem'> | null,
): { ok: boolean, entries: BookmarkEntry[] } {
	if (!storage || typeof storage.getItem !== 'function')
		return { ok: false, entries: [] }
	try {
		const raw = storage.getItem(BOOKMARKS_STORAGE_KEY)
		if (!raw)
			return { ok: true, entries: [] }
		return { ok: true, entries: sanitizeBookmarksList(JSON.parse(raw)) }
	}
	catch {
		return { ok: false, entries: [] }
	}
}

export function readBookmarks(storage?: Pick<Storage, 'getItem'> | null): BookmarkEntry[] {
	return tryReadBookmarks(storage).entries
}

export function writeBookmarks(
	entries: readonly BookmarkEntry[],
	storage?: Pick<Storage, 'setItem'> | null,
): boolean {
	if (!storage || typeof storage.setItem !== 'function')
		return false
	try {
		const safe = sanitizeBookmarksList(entries)
		storage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(safe))
		return true
	}
	catch {
		return false
	}
}

export function isBookmarked(entries: readonly BookmarkEntry[], path: unknown): boolean {
	const normalized = normalizeBookmarkPath(path)
	if (!normalized)
		return false
	return entries.some(item => item.path === normalized)
}

export function toggleBookmark(
	entries: readonly BookmarkEntry[],
	item: { path: unknown, title?: unknown, savedAt?: number },
): { entries: BookmarkEntry[], bookmarked: boolean } {
	const current = sanitizeBookmarksList(entries)
	const path = normalizeBookmarkPath(item.path)
	if (!path)
		return { entries: current, bookmarked: false }

	if (current.some(existing => existing.path === path)) {
		return {
			entries: current.filter(existing => existing.path !== path),
			bookmarked: false,
		}
	}

	const savedAt = typeof item.savedAt === 'number' && Number.isFinite(item.savedAt) && item.savedAt >= 0
		? Math.trunc(item.savedAt)
		: Date.now()
	const nextEntry: BookmarkEntry = {
		path,
		title: sanitizeBookmarkTitle(item.title),
		savedAt,
	}
	return {
		entries: sanitizeBookmarksList([nextEntry, ...current]),
		bookmarked: true,
	}
}
