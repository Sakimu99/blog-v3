export const READING_NOTES_STORAGE_KEY = 'sakimu.reader.notes'
export const MAX_NOTES_ARTICLES = 120
export const MAX_NOTE_CHARS = 2000
export const MAX_NOTE_PATH_LENGTH = 200
export const MAX_NOTE_TITLE_LENGTH = 160

export interface ReadingNoteEntry {
	path: string
	title: string
	content: string
	updatedAt: number
}

const anyWhitespaceRe = /\s/
const collapseWhitespaceRe = /\s+/g
const trailingSlashRe = /\/+$/
const validPathStartRe = /^\/(?!\/)/

function hasControlChars(input: string): boolean {
	for (let i = 0; i < input.length; i += 1) {
		const code = input.charCodeAt(i)
		if ((code >= 0 && code <= 0x1F) || (code >= 0x7F && code <= 0x9F))
			return true
	}
	return false
}

function stripInlineControlChars(input: string): string {
	let out = ''
	for (let i = 0; i < input.length; i += 1) {
		const code = input.charCodeAt(i)
		if ((code >= 0 && code <= 0x1F) || (code >= 0x7F && code <= 0x9F))
			out += ' '
		else
			out += input[i]
	}
	return out
}

function clampCodePoints(input: string, maxChars: number): string {
	if (input.length <= maxChars)
		return input
	const chars = Array.from(input)
	if (chars.length <= maxChars)
		return input
	return chars.slice(0, maxChars).join('')
}

export function normalizeNotePath(raw: unknown): string | null {
	if (typeof raw !== 'string')
		return null
	const trimmed = raw.trim()
	if (!trimmed || trimmed.length > MAX_NOTE_PATH_LENGTH)
		return null
	if (hasControlChars(trimmed) || anyWhitespaceRe.test(trimmed))
		return null
	if (!validPathStartRe.test(trimmed))
		return null
	if (trimmed.includes('\\') || trimmed.includes('?') || trimmed.includes('#') || trimmed.includes(':'))
		return null
	const segments = trimmed.split('/')
	if (segments.includes('..') || segments.includes('.'))
		return null
	const normalized = trimmed.length > 1 ? trimmed.replace(trailingSlashRe, '') : trimmed
	return normalized || null
}

export function sanitizeNoteTitle(raw: unknown): string {
	if (typeof raw !== 'string')
		return ''
	return clampCodePoints(
		stripInlineControlChars(raw)
			.replace(collapseWhitespaceRe, ' ')
			.trim(),
		MAX_NOTE_TITLE_LENGTH,
	)
}

export function sanitizeNoteText(raw: unknown): string {
	if (typeof raw !== 'string')
		return ''
	const normalizedNewlines = raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
	let out = ''
	for (let i = 0; i < normalizedNewlines.length; i += 1) {
		const ch = normalizedNewlines[i]!
		const code = normalizedNewlines.charCodeAt(i)
		if (ch === '\n') {
			out += '\n'
		}
		else if (ch === '\t') {
			out += '  '
		}
		else if ((code >= 0 && code <= 0x1F) || (code >= 0x7F && code <= 0x9F)) {
			// Strip C0/DEL/C1 control characters
			continue
		}
		else {
			out += ch
		}
	}
	return clampCodePoints(out.trim(), MAX_NOTE_CHARS)
}

export function countNoteChars(raw: unknown): number {
	if (typeof raw !== 'string' || !raw)
		return 0
	return Array.from(raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n')).length
}

export function sanitizeReadingNotesList(raw: unknown): ReadingNoteEntry[] {
	if (!Array.isArray(raw))
		return []

	const dedup = new Map<string, ReadingNoteEntry>()
	for (const item of raw) {
		if (!item || typeof item !== 'object')
			continue
		const record = item as { path?: unknown, title?: unknown, content?: unknown, updatedAt?: unknown }
		const path = normalizeNotePath(record.path)
		if (!path)
			continue
		const content = sanitizeNoteText(record.content)
		if (!content)
			continue
		const title = sanitizeNoteTitle(record.title)
		const updatedAt = typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) && record.updatedAt >= 0
			? Math.trunc(record.updatedAt)
			: 0
		const existing = dedup.get(path)
		if (!existing || updatedAt > existing.updatedAt)
			dedup.set(path, { path, title, content, updatedAt })
	}

	return [...dedup.values()]
		.sort((a, b) => (b.updatedAt - a.updatedAt) || a.path.localeCompare(b.path))
		.slice(0, MAX_NOTES_ARTICLES)
}

export function tryReadReadingNotes(
	storage?: Pick<Storage, 'getItem'> | null,
): { ok: boolean, entries: ReadingNoteEntry[] } {
	if (!storage || typeof storage.getItem !== 'function')
		return { ok: false, entries: [] }
	try {
		const raw = storage.getItem(READING_NOTES_STORAGE_KEY)
		if (!raw)
			return { ok: true, entries: [] }
		return { ok: true, entries: sanitizeReadingNotesList(JSON.parse(raw)) }
	}
	catch {
		return { ok: false, entries: [] }
	}
}

export function readReadingNotes(storage?: Pick<Storage, 'getItem'> | null): ReadingNoteEntry[] {
	return tryReadReadingNotes(storage).entries
}

export function writeReadingNotes(
	entries: readonly ReadingNoteEntry[],
	storage?: Pick<Storage, 'setItem'> | null,
): boolean {
	if (!storage || typeof storage.setItem !== 'function')
		return false
	try {
		const safe = sanitizeReadingNotesList(entries)
		storage.setItem(READING_NOTES_STORAGE_KEY, JSON.stringify(safe))
		return true
	}
	catch {
		return false
	}
}

export function getReadingNoteByPath(
	entries: readonly ReadingNoteEntry[],
	path: unknown,
): ReadingNoteEntry | undefined {
	const normalized = normalizeNotePath(path)
	if (!normalized)
		return undefined
	return entries.find(entry => entry.path === normalized)
}

export function upsertReadingNote(
	entries: readonly ReadingNoteEntry[],
	item: { path: unknown, title?: unknown, content: unknown, updatedAt?: number },
): { entries: ReadingNoteEntry[], saved: boolean, removed: boolean } {
	const current = sanitizeReadingNotesList(entries)
	const path = normalizeNotePath(item.path)
	if (!path)
		return { entries: current, saved: false, removed: false }

	const content = sanitizeNoteText(item.content)
	if (!content) {
		const existed = current.some(entry => entry.path === path)
		return {
			entries: existed ? current.filter(entry => entry.path !== path) : current,
			saved: false,
			removed: existed,
		}
	}

	const updatedAt = typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) && item.updatedAt >= 0
		? Math.trunc(item.updatedAt)
		: Date.now()
	const nextEntry: ReadingNoteEntry = {
		path,
		title: sanitizeNoteTitle(item.title),
		content,
		updatedAt,
	}
	const withoutOld = current.filter(entry => entry.path !== path)
	return {
		entries: sanitizeReadingNotesList([nextEntry, ...withoutOld]),
		saved: true,
		removed: false,
	}
}

export function deleteReadingNote(
	entries: readonly ReadingNoteEntry[],
	path: unknown,
): { entries: ReadingNoteEntry[], removed: boolean } {
	const current = sanitizeReadingNotesList(entries)
	const normalized = normalizeNotePath(path)
	if (!normalized)
		return { entries: current, removed: false }
	const filtered = current.filter(entry => entry.path !== normalized)
	return {
		entries: filtered,
		removed: filtered.length < current.length,
	}
}
