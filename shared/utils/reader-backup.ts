import type { BookmarkEntry } from './bookmarks'
import type { ReaderFontSize, ReaderLineHeight } from './reader-prefs'
import type { ReadingHistoryEntry } from './reading-history'
import type { ReadingNoteEntry } from './reading-notes'
import { sanitizeBookmarksList } from './bookmarks'
import { normalizeReaderFontSize, normalizeReaderLineHeight } from './reader-prefs'
import { normalizeMonthlyReadingGoal } from './reading-goal'
import { sanitizeReadingHistoryList } from './reading-history'
import { sanitizeReadingNotesList } from './reading-notes'

export const READER_BACKUP_FORMAT = 'blog-reader-backup-1' as const
export const MAX_READER_BACKUP_BYTES = 65_536

export interface ReaderBackupPayload {
	format: typeof READER_BACKUP_FORMAT
	exportedAt: number
	fontSize: ReaderFontSize
	lineHeight: ReaderLineHeight
	monthlyGoal?: number
	bookmarks: BookmarkEntry[]
	history: ReadingHistoryEntry[]
	notes: ReadingNoteEntry[]
}

export interface ReaderBackupInput {
	fontSize?: unknown
	lineHeight?: unknown
	monthlyGoal?: unknown
	bookmarks?: unknown
	history?: unknown
	notes?: unknown
	exportedAt?: number
}

export type ReaderBackupParseResult
	= | {
		ok: true
		data: ReaderBackupPayload
		droppedBookmarks: number
		droppedHistory: number
		droppedNotes: number
	}
	| {
		ok: false
		error: string
	}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function utf8ByteLength(input: string): number {
	return new TextEncoder().encode(input).byteLength
}

function normalizeTimestamp(raw: unknown, fallback: number): number {
	if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0)
		return Math.trunc(raw)
	return fallback
}

export function serializeReaderBackup(input: ReaderBackupInput = {}): string {
	const payload: ReaderBackupPayload = {
		format: READER_BACKUP_FORMAT,
		exportedAt: normalizeTimestamp(input.exportedAt, Date.now()),
		fontSize: normalizeReaderFontSize(input.fontSize),
		lineHeight: normalizeReaderLineHeight(input.lineHeight),
		...(input.monthlyGoal !== undefined ? { monthlyGoal: normalizeMonthlyReadingGoal(input.monthlyGoal) } : {}),
		bookmarks: sanitizeBookmarksList(input.bookmarks ?? []),
		history: sanitizeReadingHistoryList(input.history ?? []),
		notes: sanitizeReadingNotesList(input.notes ?? []),
	}
	return JSON.stringify(payload, null, 2)
}

export function parseReaderBackup(rawJson: unknown): ReaderBackupParseResult {
	if (typeof rawJson !== 'string')
		return { ok: false, error: '请先粘贴阅读数据备份 JSON。' }

	// 前置字节上限检查（在 trim / JSON.parse 之前 O(1) 拦截超长空白炸弹）
	if (rawJson.length > MAX_READER_BACKUP_BYTES || utf8ByteLength(rawJson) > MAX_READER_BACKUP_BYTES)
		return { ok: false, error: '备份内容超过 64 KiB 上限，已拒绝解析。' }

	if (!rawJson.trim())
		return { ok: false, error: '请先粘贴阅读数据备份 JSON。' }

	let parsed: unknown
	try {
		parsed = JSON.parse(rawJson, (key, value) => {
			if (DANGEROUS_KEYS.has(key))
				return undefined
			return value
		})
	}
	catch {
		return { ok: false, error: 'JSON 格式无效，请确认粘贴了完整的阅读数据备份。' }
	}

	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
		return { ok: false, error: '备份顶层必须是 JSON 对象。' }

	const record = parsed as {
		format?: unknown
		exportedAt?: unknown
		fontSize?: unknown
		lineHeight?: unknown
		monthlyGoal?: unknown
		bookmarks?: unknown
		history?: unknown
		notes?: unknown
	}

	if (record.format !== READER_BACKUP_FORMAT)
		return { ok: false, error: `不支持的备份格式，仅支持 ${READER_BACKUP_FORMAT}。` }

	if (record.bookmarks !== undefined && !Array.isArray(record.bookmarks))
		return { ok: false, error: '备份字段 bookmarks 必须是数组。' }

	if (record.history !== undefined && !Array.isArray(record.history))
		return { ok: false, error: '备份字段 history 必须是数组。' }

	if (record.notes !== undefined && !Array.isArray(record.notes))
		return { ok: false, error: '备份字段 notes 必须是数组。' }

	const rawBookmarks = Array.isArray(record.bookmarks) ? record.bookmarks : []
	const rawHistory = Array.isArray(record.history) ? record.history : []
	const rawNotes = Array.isArray(record.notes) ? record.notes : []
	const bookmarks = sanitizeBookmarksList(rawBookmarks)
	const history = sanitizeReadingHistoryList(rawHistory)
	const notes = sanitizeReadingNotesList(rawNotes)

	return {
		ok: true,
		data: {
			format: READER_BACKUP_FORMAT,
			exportedAt: normalizeTimestamp(record.exportedAt, 0),
			fontSize: normalizeReaderFontSize(record.fontSize),
			lineHeight: normalizeReaderLineHeight(record.lineHeight),
			...(record.monthlyGoal !== undefined ? { monthlyGoal: normalizeMonthlyReadingGoal(record.monthlyGoal) } : {}),
			bookmarks,
			history,
			notes,
		},
		droppedBookmarks: Math.max(0, rawBookmarks.length - bookmarks.length),
		droppedHistory: Math.max(0, rawHistory.length - history.length),
		droppedNotes: Math.max(0, rawNotes.length - notes.length),
	}
}
