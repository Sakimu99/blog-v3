import { describe, expect, it } from 'vitest'
import { MAX_BOOKMARKS } from '../../shared/utils/bookmarks'
import {
	MAX_READER_BACKUP_BYTES,
	parseReaderBackup,
	READER_BACKUP_FORMAT,
	serializeReaderBackup,
} from '../../shared/utils/reader-backup'
import { MAX_READING_HISTORY } from '../../shared/utils/reading-history'

describe('reader-backup serialization and validation', () => {
	it('roundtrips fontSize, lineHeight, bookmarks, and reading history with format blog-reader-backup-1', () => {
		const serialized = serializeReaderBackup({
			exportedAt: 1_766_620_000_000,
			fontSize: 'xlarge',
			lineHeight: 'relaxed',
			bookmarks: [
				{ path: '/2026/10005-blog-giscus-comment/', title: '  Giscus\x00评论指南  ', savedAt: 2000 },
				{ path: '/2026/10003-terminal_better_macos', title: '终端美化', savedAt: 1000 },
			],
			history: [
				{ path: '/2026/10004-weixin-hermes-bot', title: 'Hermes Bot', progressPct: 68.4, visitedAt: 3000 },
			],
		})

		const parsed = parseReaderBackup(serialized)
		expect(parsed.ok).toBe(true)
		if (!parsed.ok)
			return
		expect(parsed.data.format).toBe(READER_BACKUP_FORMAT)
		expect(parsed.data.exportedAt).toBe(1_766_620_000_000)
		expect(parsed.data.fontSize).toBe('xlarge')
		expect(parsed.data.lineHeight).toBe('relaxed')
		expect(parsed.data.bookmarks).toEqual([
			{ path: '/2026/10005-blog-giscus-comment', title: 'Giscus 评论指南', savedAt: 2000 },
			{ path: '/2026/10003-terminal_better_macos', title: '终端美化', savedAt: 1000 },
		])
		expect(parsed.data.history).toEqual([
			{ path: '/2026/10004-weixin-hermes-bot', title: 'Hermes Bot', progressPct: 68, visitedAt: 3000 },
		])
		expect(parsed.droppedBookmarks).toBe(0)
		expect(parsed.droppedHistory).toBe(0)
	})

	it('rejects empty, malformed JSON, wrong format version, non-object root, and >64 KiB whitespace bombs upfront', () => {
		expect(parseReaderBackup('').ok).toBe(false)
		expect(parseReaderBackup('   ').ok).toBe(false)
		expect(parseReaderBackup('{broken').ok).toBe(false)
		expect(parseReaderBackup('[]').ok).toBe(false)
		expect(parseReaderBackup('{"format":"unknown-v99"}').ok).toBe(false)
		expect(parseReaderBackup(JSON.stringify({ format: READER_BACKUP_FORMAT, bookmarks: 'bad' })).ok).toBe(false)
		expect(parseReaderBackup(JSON.stringify({ format: READER_BACKUP_FORMAT, history: 123 })).ok).toBe(false)

		const whitespaceBomb = ' '.repeat(MAX_READER_BACKUP_BYTES + 1)
		const bombRes = parseReaderBackup(whitespaceBomb)
		expect(bombRes.ok).toBe(false)
		if (!bombRes.ok)
			expect(bombRes.error).toContain('64 KiB')

		const multibyteBomb = JSON.stringify({
			format: READER_BACKUP_FORMAT,
			bookmarks: [{ path: '/a', title: '中'.repeat(22_000), savedAt: 1 }],
		})
		expect(parseReaderBackup(multibyteBomb).ok).toBe(false)
	})

	it('stays backward-compatible with legacy blog-reader-backup-1 payloads missing lineHeight', () => {
		const legacyJson = JSON.stringify({
			format: READER_BACKUP_FORMAT,
			exportedAt: 1_766_600_000_000,
			fontSize: 'large',
			bookmarks: [{ path: '/2026/10001-hello-world', title: 'Hello', savedAt: 100 }],
			history: [],
		})
		const parsed = parseReaderBackup(legacyJson)
		expect(parsed.ok).toBe(true)
		if (!parsed.ok)
			return
		expect(parsed.data.fontSize).toBe('large')
		expect(parsed.data.lineHeight).toBe('normal')
		expect(parsed.data.bookmarks).toHaveLength(1)
	})

	it('filters malicious paths, enforces 50/20 caps, normalizes unknown fontSize/lineHeight, and strips prototype-pollution keys', () => {
		const raw = JSON.stringify({
			format: READER_BACKUP_FORMAT,
			fontSize: '999px; background:url(javascript:alert(1))',
			lineHeight: '999; expression(alert(1))',
			bookmarks: [
				{ path: 'https://evil.example/x', title: 'evil', savedAt: 1 },
				{ path: '//evil.example/x', title: 'proto-rel', savedAt: 2 },
				{ path: '/2026/../secret', title: 'traversal', savedAt: 3 },
				{ path: 'javascript:alert(1)', title: 'js', savedAt: 4 },
				...Array.from({ length: MAX_BOOKMARKS + 10 }, (_, idx) => ({
					path: `/2026/post-${idx}`,
					title: `Post ${idx}`,
					savedAt: 100 + idx,
				})),
			],
			history: [
				{ path: '/bad?query=1', title: 'query', progressPct: 50, visitedAt: 1 },
				...Array.from({ length: MAX_READING_HISTORY + 8 }, (_, idx) => ({
					path: `/2026/hist-${idx}`,
					title: `Hist ${idx}`,
					progressPct: 150,
					visitedAt: 500 + idx,
				})),
			],
		})
		// Inject __proto__ key in raw JSON text
		const withProto = `${raw.slice(0, 1)}"__proto__":{"polluted":true},"constructor":{"bad":1},${raw.slice(1)}`
		const parsed = parseReaderBackup(withProto)
		expect(parsed.ok).toBe(true)
		if (!parsed.ok)
			return
		expect(parsed.data.fontSize).toBe('normal')
		expect(parsed.data.lineHeight).toBe('normal')
		expect(parsed.data.bookmarks).toHaveLength(MAX_BOOKMARKS)
		expect(parsed.data.history).toHaveLength(MAX_READING_HISTORY)
		expect(parsed.data.history[0]?.progressPct).toBe(100)
		expect(parsed.droppedBookmarks).toBe(14)
		expect(parsed.droppedHistory).toBe(9)
		expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
	})
})
