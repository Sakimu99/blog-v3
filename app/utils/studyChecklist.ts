import { normalizeNotePath } from '~~/shared/utils/reading-notes'

export interface ChecklistStorageLike {
	getItem: (key: string) => string | null
	setItem: (key: string, value: string) => void
}

export const STUDY_CHECKLIST_STORAGE_KEY = 'sakimu.reader.checklist.v1'
export const MAX_CHECKLIST_PATHS = 64
export const MAX_CHECKLIST_ITEMS_PER_ARTICLE = 12
export const MAX_CHECKLIST_ITEM_CHARS = 200

export interface StudyChecklistItem {
	id: string
	text: string
	done: boolean
	createdAt: number
}

export interface ArticleChecklistEntry {
	path: string
	title?: string
	updatedAt: number
	items: StudyChecklistItem[]
}

export interface StudyChecklistReadResult {
	ok: boolean
	entries: ArticleChecklistEntry[]
}

export interface AddChecklistItemResult {
	entries: ArticleChecklistEntry[]
	added: boolean
	duplicate: boolean
	limitReached: boolean
	item?: StudyChecklistItem
}

export interface MutateChecklistResult {
	entries: ArticleChecklistEntry[]
	changed: boolean
}

const invisibleFormatRe = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g
const whitespaceRe = /\s+/g
const pathQueryHashRe = /[?#]/

function stripControlChars(input: string): string {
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

export function sanitizeChecklistItemText(raw: unknown): string {
	if (typeof raw !== 'string')
		return ''
	const cleaned = stripControlChars(raw)
		.replace(invisibleFormatRe, '')
		.replace(whitespaceRe, ' ')
		.trim()
	if (!cleaned)
		return ''
	const chars = Array.from(cleaned)
	if (chars.length <= MAX_CHECKLIST_ITEM_CHARS)
		return cleaned
	return chars.slice(0, MAX_CHECKLIST_ITEM_CHARS).join('').trim()
}

export function normalizeChecklistPath(raw: unknown): string {
	if (typeof raw !== 'string')
		return ''
	const stripped = raw.trim().split(pathQueryHashRe, 1)[0] ?? ''
	return normalizeNotePath(stripped) ?? ''
}

function sanitizeOptionalTitle(raw: unknown): string | undefined {
	if (typeof raw !== 'string')
		return undefined
	const cleaned = stripControlChars(raw)
		.replace(invisibleFormatRe, '')
		.replace(whitespaceRe, ' ')
		.trim()
	if (!cleaned)
		return undefined
	return Array.from(cleaned).slice(0, 120).join('')
}

function normalizeTimestamp(raw: unknown, fallback: number): number {
	return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : fallback
}

function nextChecklistItemId(existing: readonly StudyChecklistItem[], nowMs: number): string {
	const used = new Set(existing.map(item => item.id))
	let seq = existing.length + 1
	let candidate = `chk-${nowMs}-${seq}`
	while (used.has(candidate)) {
		seq += 1
		candidate = `chk-${nowMs}-${seq}`
	}
	return candidate
}

function sanitizeItemsList(rawItems: unknown, fallbackNow: number): StudyChecklistItem[] {
	if (!Array.isArray(rawItems))
		return []
	const out: StudyChecklistItem[] = []
	const seenText = new Set<string>()
	const seenIds = new Set<string>()
	for (const raw of rawItems) {
		if (!raw || typeof raw !== 'object')
			continue
		const obj = raw as Record<string, unknown>
		const text = sanitizeChecklistItemText(obj.text)
		if (!text)
			continue
		const lower = text.toLowerCase()
		if (seenText.has(lower))
			continue
		seenText.add(lower)
		const createdAt = normalizeTimestamp(obj.createdAt, fallbackNow)
		let id = typeof obj.id === 'string' && obj.id.trim()
			? stripControlChars(obj.id).replace(invisibleFormatRe, '').trim().slice(0, 48)
			: ''
		if (!id || seenIds.has(id))
			id = nextChecklistItemId(out, createdAt)
		seenIds.add(id)
		out.push({
			id,
			text,
			done: obj.done === true,
			createdAt,
		})
		if (out.length >= MAX_CHECKLIST_ITEMS_PER_ARTICLE)
			break
	}
	return out
}

export function normalizeChecklistEntries(
	rawEntries: unknown,
	fallbackNow = Date.now(),
): ArticleChecklistEntry[] {
	if (!Array.isArray(rawEntries))
		return []
	const byPath = new Map<string, ArticleChecklistEntry>()
	for (const raw of rawEntries) {
		if (!raw || typeof raw !== 'object')
			continue
		const obj = raw as Record<string, unknown>
		const path = normalizeChecklistPath(obj.path)
		if (!path)
			continue
		const updatedAt = normalizeTimestamp(obj.updatedAt, fallbackNow)
		const items = sanitizeItemsList(obj.items, updatedAt)
		if (items.length === 0)
			continue
		const existing = byPath.get(path)
		if (!existing || updatedAt >= existing.updatedAt) {
			byPath.set(path, {
				path,
				title: sanitizeOptionalTitle(obj.title),
				updatedAt,
				items,
			})
		}
	}
	return [...byPath.values()]
		.sort((a, b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path))
		.slice(0, MAX_CHECKLIST_PATHS)
}

export function parseStudyChecklists(raw: string | null): ArticleChecklistEntry[] {
	if (!raw || typeof raw !== 'string')
		return []
	try {
		const parsed = JSON.parse(raw)
		return normalizeChecklistEntries(parsed)
	}
	catch {
		return []
	}
}

export function tryReadStudyChecklists(storage: ChecklistStorageLike | null): StudyChecklistReadResult {
	if (!storage)
		return { ok: false, entries: [] }
	try {
		const raw = storage.getItem(STUDY_CHECKLIST_STORAGE_KEY)
		return { ok: true, entries: parseStudyChecklists(raw) }
	}
	catch {
		return { ok: false, entries: [] }
	}
}

export function writeStudyChecklists(
	entries: readonly ArticleChecklistEntry[],
	storage: ChecklistStorageLike | null,
): boolean {
	if (!storage)
		return false
	try {
		const normalized = normalizeChecklistEntries(entries)
		storage.setItem(STUDY_CHECKLIST_STORAGE_KEY, JSON.stringify(normalized))
		return true
	}
	catch {
		return false
	}
}

export function getChecklistForPath(
	entries: readonly ArticleChecklistEntry[],
	path?: string,
): StudyChecklistItem[] {
	const norm = normalizeChecklistPath(path)
	if (!norm)
		return []
	const found = entries.find(entry => normalizeChecklistPath(entry.path) === norm)
	return found ? found.items : []
}

export function countChecklistProgress(items: readonly StudyChecklistItem[]): {
	done: number
	total: number
	pct: number
} {
	const total = items.length
	if (total === 0)
		return { done: 0, total: 0, pct: 0 }
	const done = items.filter(item => item.done).length
	return {
		done,
		total,
		pct: Math.round((done / total) * 100),
	}
}

export function addChecklistItem(
	entries: readonly ArticleChecklistEntry[],
	input: { path?: string, title?: string, text: string, nowMs?: number },
): AddChecklistItemResult {
	const path = normalizeChecklistPath(input.path)
	const text = sanitizeChecklistItemText(input.text)
	if (!path || !text)
		return { entries: [...entries], added: false, duplicate: false, limitReached: false }

	const nowMs = normalizeTimestamp(input.nowMs, Date.now())
	const existing = entries.find(entry => normalizeChecklistPath(entry.path) === path)
	const currentItems = existing ? existing.items : []

	if (currentItems.some(item => item.text.toLowerCase() === text.toLowerCase())) {
		return { entries: [...entries], added: false, duplicate: true, limitReached: false }
	}
	if (currentItems.length >= MAX_CHECKLIST_ITEMS_PER_ARTICLE) {
		return { entries: [...entries], added: false, duplicate: false, limitReached: true }
	}

	const newItem: StudyChecklistItem = {
		id: nextChecklistItemId(currentItems, nowMs),
		text,
		done: false,
		createdAt: nowMs,
	}

	const updatedEntry: ArticleChecklistEntry = {
		path,
		title: sanitizeOptionalTitle(input.title) ?? existing?.title,
		updatedAt: nowMs,
		items: [...currentItems, newItem],
	}

	const others = entries.filter(entry => normalizeChecklistPath(entry.path) !== path)
	const nextEntries = normalizeChecklistEntries([updatedEntry, ...others], nowMs)
	return {
		entries: nextEntries,
		added: true,
		duplicate: false,
		limitReached: false,
		item: newItem,
	}
}

export function toggleChecklistItem(
	entries: readonly ArticleChecklistEntry[],
	path: string | undefined,
	itemId: string,
	nowMs = Date.now(),
): MutateChecklistResult {
	const norm = normalizeChecklistPath(path)
	if (!norm || !itemId)
		return { entries: [...entries], changed: false }

	let changed = false
	const nextEntries = entries.map((entry) => {
		if (normalizeChecklistPath(entry.path) !== norm)
			return entry
		const nextItems = entry.items.map((item) => {
			if (item.id !== itemId)
				return item
			changed = true
			return { ...item, done: !item.done }
		})
		return changed ? { ...entry, updatedAt: normalizeTimestamp(nowMs, Date.now()), items: nextItems } : entry
	})

	return {
		entries: changed ? normalizeChecklistEntries(nextEntries, nowMs) : [...entries],
		changed,
	}
}

export function removeChecklistItem(
	entries: readonly ArticleChecklistEntry[],
	path: string | undefined,
	itemId: string,
	nowMs = Date.now(),
): MutateChecklistResult {
	const norm = normalizeChecklistPath(path)
	if (!norm || !itemId)
		return { entries: [...entries], changed: false }

	let changed = false
	const nextEntries: ArticleChecklistEntry[] = []
	for (const entry of entries) {
		if (normalizeChecklistPath(entry.path) !== norm) {
			nextEntries.push(entry)
			continue
		}
		const filtered = entry.items.filter(item => item.id !== itemId)
		if (filtered.length !== entry.items.length) {
			changed = true
			if (filtered.length > 0) {
				nextEntries.push({
					...entry,
					updatedAt: normalizeTimestamp(nowMs, Date.now()),
					items: filtered,
				})
			}
		}
		else {
			nextEntries.push(entry)
		}
	}

	return {
		entries: changed ? normalizeChecklistEntries(nextEntries, nowMs) : [...entries],
		changed,
	}
}

export function clearChecklistForPath(
	entries: readonly ArticleChecklistEntry[],
	path?: string,
): MutateChecklistResult {
	const norm = normalizeChecklistPath(path)
	if (!norm)
		return { entries: [...entries], changed: false }
	const filtered = entries.filter(entry => normalizeChecklistPath(entry.path) !== norm)
	return {
		entries: filtered,
		changed: filtered.length !== entries.length,
	}
}
