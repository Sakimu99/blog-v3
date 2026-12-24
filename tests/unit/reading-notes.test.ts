import { describe, expect, it } from 'vitest'
import { buildReadingListMarkdown } from '~~/app/utils/readingDigest'
import {
	buildReadingNoteExcerpt,
	buildStudyNotebookMarkdown,
	filterStudyNotes,
	formatArticleNoteMarkdown,
	MAX_NOTEBOOK_EXPORT_BYTES,
	STUDY_NOTEBOOK_FILENAME,
} from '~~/app/utils/readingNotes'
import {
	parseReaderBackup,
	READER_BACKUP_FORMAT,
	serializeReaderBackup,
} from '../../shared/utils/reader-backup'
import {
	countNoteChars,
	deleteReadingNote,
	getReadingNoteByPath,
	MAX_NOTE_CHARS,
	MAX_NOTES_ARTICLES,
	normalizeNotePath,
	READING_NOTES_STORAGE_KEY,
	sanitizeNoteText,
	tryReadReadingNotes,
	upsertReadingNote,
	writeReadingNotes,
} from '../../shared/utils/reading-notes'

describe('readingNotes local study-notes engine, backup roundtrip, and digest integration', () => {
	it('validates paths deterministically with non-global regex and strips control characters cleanly', () => {
		// Repeated calls must never suffer RegExp.lastIndex drift
		for (let i = 0; i < 4; i += 1) {
			expect(normalizeNotePath('/2026/10005-blog-giscus-comment/')).toBe('/2026/10005-blog-giscus-comment')
			expect(normalizeNotePath('/2026/中文-slug')).toBe('/2026/中文-slug')
			expect(normalizeNotePath('//evil.example/a')).toBeNull()
			expect(normalizeNotePath('https://evil.example/a')).toBeNull()
			expect(normalizeNotePath('javascript:alert(1)')).toBeNull()
			expect(normalizeNotePath('/2026/../secret')).toBeNull()
			expect(normalizeNotePath('/2026/post?x=1')).toBeNull()
			expect(normalizeNotePath('/2026/post#hash')).toBeNull()
			expect(normalizeNotePath('/2026/bad\x00path')).toBeNull()
		}

		const cleaned = sanitizeNoteText('  第一行\x00\x07\x7F\r\n\t第二行\x85结束  ')
		expect(cleaned).toBe('第一行\n  第二行结束')

		// Codepoint-safe clamping at MAX_NOTE_CHARS (2000) without splitting surrogate pairs
		const emojiLong = '🚀'.repeat(MAX_NOTE_CHARS + 25)
		const clamped = sanitizeNoteText(emojiLong)
		expect(countNoteChars(clamped)).toBe(MAX_NOTE_CHARS)
		expect(Array.from(clamped).every(ch => ch === '🚀')).toBe(true)
	})

	it('supports upsert, update, delete, empty-content removal, and MAX_NOTES_ARTICLES (120) cap', () => {
		let list = upsertReadingNote([], {
			path: '/2026/10005-blog-giscus-comment/',
			title: 'Giscus 评论指南',
			content: '核心要点：开启 Strict title matching',
			updatedAt: 1000,
		})
		expect(list.saved).toBe(true)
		expect(list.removed).toBe(false)
		expect(getReadingNoteByPath(list.entries, '/2026/10005-blog-giscus-comment')?.content).toBe('核心要点：开启 Strict title matching')

		// Update same path
		list = upsertReadingNote(list.entries, {
			path: '/2026/10005-blog-giscus-comment',
			title: 'Giscus 评论指南',
			content: '更新后的笔记内容',
			updatedAt: 2000,
		})
		expect(list.entries).toHaveLength(1)
		expect(list.entries[0]?.content).toBe('更新后的笔记内容')

		// Saving whitespace-only removes existing note
		const clearedByBlank = upsertReadingNote(list.entries, {
			path: '/2026/10005-blog-giscus-comment',
			content: '   \n\t  ',
		})
		expect(clearedByBlank.saved).toBe(false)
		expect(clearedByBlank.removed).toBe(true)
		expect(clearedByBlank.entries).toHaveLength(0)

		// Delete helper
		const removed = deleteReadingNote(list.entries, '/2026/10005-blog-giscus-comment/')
		expect(removed.removed).toBe(true)
		expect(removed.entries).toHaveLength(0)

		// Bounded to MAX_NOTES_ARTICLES (120), keeping newest updatedAt
		let many = list.entries
		for (let i = 0; i < MAX_NOTES_ARTICLES + 15; i += 1) {
			many = upsertReadingNote(many, {
				path: `/2026/post-${i}`,
				title: `Post ${i}`,
				content: `Note ${i}`,
				updatedAt: 10_000 + i,
			}).entries
		}
		expect(many).toHaveLength(MAX_NOTES_ARTICLES)
		expect(many[0]?.path).toBe(`/2026/post-${MAX_NOTES_ARTICLES + 14}`)
	})

	it('falls back cleanly when localStorage throws QuotaExceededError or SecurityError', () => {
		const map = new Map<string, string>()
		const memoryStorage: Pick<Storage, 'getItem' | 'setItem'> = {
			getItem: key => map.get(key) ?? null,
			setItem: (key, val) => { map.set(key, val) },
		}

		const entries = upsertReadingNote([], {
			path: '/2026/10005-blog-giscus-comment',
			title: 'Giscus',
			content: '持久化测试',
			updatedAt: 5000,
		}).entries

		expect(writeReadingNotes(entries, memoryStorage)).toBe(true)
		expect(map.has(READING_NOTES_STORAGE_KEY)).toBe(true)
		const loaded = tryReadReadingNotes(memoryStorage)
		expect(loaded.ok).toBe(true)
		expect(loaded.entries).toEqual(entries)

		const brokenStorage: Pick<Storage, 'getItem' | 'setItem'> = {
			getItem: () => { throw new Error('SecurityError') },
			setItem: () => { throw new Error('QuotaExceededError') },
		}
		expect(writeReadingNotes(entries, brokenStorage)).toBe(false)
		expect(tryReadReadingNotes(brokenStorage)).toEqual({ ok: false, entries: [] })
		expect(tryReadReadingNotes(null)).toEqual({ ok: false, entries: [] })
	})

	it('roundtrips notes in blog-reader-backup-1 while remaining 100% compatible with legacy backups', () => {
		const serialized = serializeReaderBackup({
			exportedAt: 1_766_700_000_000,
			fontSize: 'large',
			lineHeight: 'relaxed',
			bookmarks: [{ path: '/2026/10005-blog-giscus-comment', title: 'Giscus', savedAt: 100 }],
			history: [{ path: '/2026/10005-blog-giscus-comment', title: 'Giscus', progressPct: 50, visitedAt: 200 }],
			notes: [
				{ path: '/2026/10005-blog-giscus-comment/', title: 'Giscus', content: '第一条笔记\n第二行', updatedAt: 300 },
				{ path: 'https://evil.example/x', title: 'bad', content: 'dropped', updatedAt: 400 },
			],
		})
		const parsed = parseReaderBackup(serialized)
		expect(parsed.ok).toBe(true)
		if (!parsed.ok)
			return
		expect(parsed.data.notes).toEqual([
			{ path: '/2026/10005-blog-giscus-comment', title: 'Giscus', content: '第一条笔记\n第二行', updatedAt: 300 },
		])
		expect(parsed.droppedNotes).toBe(0)

		// Legacy v1 backup without notes field parses cleanly with empty notes[]
		const legacy = JSON.stringify({
			format: READER_BACKUP_FORMAT,
			exportedAt: 1_766_600_000_000,
			fontSize: 'normal',
			bookmarks: [],
			history: [],
		})
		const legacyParsed = parseReaderBackup(legacy)
		expect(legacyParsed.ok).toBe(true)
		if (legacyParsed.ok) {
			expect(legacyParsed.data.notes).toEqual([])
			expect(legacyParsed.droppedNotes).toBe(0)
		}

		// Non-array notes field rejected cleanly
		expect(parseReaderBackup(JSON.stringify({ format: READER_BACKUP_FORMAT, notes: 'invalid' })).ok).toBe(false)
	})

	it('attaches escaped single-line note excerpts to reading-list Markdown and formats article note Markdown safely', () => {
		const noteContent = '记住 <script>alert(1)</script> & `rm -rf` | [link]\n第二行摘要'
		expect(buildReadingNoteExcerpt(noteContent)).toBe('记住 &lt;script&gt;alert(1)&lt;/script&gt; &amp; \\`rm -rf\\` \\| \\[link\\] 第二行摘要')

		const singleMd = formatArticleNoteMarkdown({
			title: 'Giscus [评论]',
			path: '/2026/10005-blog-giscus-comment',
			content: noteContent,
			siteOrigin: 'https://blog.sakimu.com',
		})
		expect(singleMd).toContain('## 学习笔记 · [Giscus \\[评论\\]](https://blog.sakimu.com/2026/10005-blog-giscus-comment)')
		expect(singleMd).toContain('> 记住 &lt;script&gt;alert(1)&lt;/script&gt;')
		expect(singleMd).toContain('> 第二行摘要')
		expect(singleMd).not.toContain('<script>')

		const listMd = buildReadingListMarkdown(
			[
				{ path: '/2026/10005-blog-giscus-comment', title: '迁移到 Giscus', date: '2026-04-01' },
				{ path: '/2026/10001-hello-world', title: 'Hello World', date: '2026-01-05' },
			],
			{
				notesEntries: [
					{
						path: '/2026/10005-blog-giscus-comment',
						title: '迁移到 Giscus',
						content: noteContent,
						updatedAt: 500,
					},
				],
			},
		)
		expect(listMd.markdown).toContain('   > 笔记：记住 &lt;script&gt;alert(1)&lt;/script&gt; &amp; \\`rm -rf\\` \\| \\[link\\] 第二行摘要')
		expect(listMd.markdown).not.toContain('<script>')
	})

	it('filters study notes across title/content and exports escaped, UTF-8-bounded Markdown notebooks', () => {
		const notes = [
			{
				path: '/2026/10005-blog-giscus-comment',
				title: 'Giscus',
				content: '核心要点：<script>xss</script> & `strict` | [ref]\n多行记录',
				updatedAt: 2000,
			},
			{
				path: '/2026/10003-terminal_better_macos',
				title: 'macOS 终端',
				content: '使用 Starship 与 Ghostty',
				updatedAt: 1000,
			},
		]
		const titleLookup = new Map([
			['/2026/10005-blog-giscus-comment', '迁移到 Giscus [评论]'],
			['/2026/10003-terminal_better_macos', 'macOS 终端美化指南'],
		])

		expect(filterStudyNotes(notes, '', titleLookup)).toHaveLength(2)
		expect(filterStudyNotes(notes, 'ghostty 终端', titleLookup).map(n => n.path)).toEqual(['/2026/10003-terminal_better_macos'])
		expect(filterStudyNotes(notes, '迁移 giscus', titleLookup).map(n => n.path)).toEqual(['/2026/10005-blog-giscus-comment'])
		expect(filterStudyNotes(notes, 'no-such-term', titleLookup)).toEqual([])

		const empty = buildStudyNotebookMarkdown([])
		expect(empty.count).toBe(0)
		expect(empty.filename).toBe(STUDY_NOTEBOOK_FILENAME)
		expect(empty.markdown).toContain('暂无可导出的学习笔记')

		const nb = buildStudyNotebookMarkdown(notes, {
			siteOrigin: 'https://blog.sakimu.com',
			siteTitle: 'Sakimu <Blog>',
			query: 'giscus',
			titleLookup,
		})
		expect(nb.count).toBe(2)
		expect(nb.truncated).toBe(false)
		expect(nb.byteLength).toBeLessThanOrEqual(MAX_NOTEBOOK_EXPORT_BYTES)
		expect(nb.markdown).toContain('# Sakimu &lt;Blog&gt; · 个人学习笔记本')
		expect(nb.markdown).toContain('## 1. [迁移到 Giscus \\[评论\\]](https://blog.sakimu.com/2026/10005-blog-giscus-comment)')
		expect(nb.markdown).toContain('> 核心要点：&lt;script&gt;xss&lt;/script&gt; &amp; \\`strict\\` \\| \\[ref\\]')
		expect(nb.markdown).toContain('> 多行记录')
		expect(nb.markdown).not.toContain('<script>')

		// UTF-8 codepoint-safe clamping at small cap without producing U+FFFD
		const hugeNotes = Array.from({ length: 40 }, (_, i) => ({
			path: `/2026/post-${i}`,
			title: `文章标题🚀-${i}`,
			content: '中文笔记内容🚀'.repeat(40),
			updatedAt: 5000 + i,
		}))
		const clamped = buildStudyNotebookMarkdown(hugeNotes, { maxBytes: 1024 })
		expect(clamped.truncated).toBe(true)
		expect(clamped.byteLength).toBeLessThanOrEqual(1024)
		expect(clamped.markdown).not.toContain('\uFFFD')
	})
})
