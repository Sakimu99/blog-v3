import { describe, expect, it } from 'vitest'
import { filterArchiveArticles } from '~~/shared/utils/archive-filter'
import {
	BOOKMARKS_STORAGE_KEY,
	isBookmarked,
	MAX_BOOKMARKS,
	normalizeBookmarkPath,
	readBookmarks,
	sanitizeBookmarksList,
	toggleBookmark,
	tryReadBookmarks,
	writeBookmarks,
} from '~~/shared/utils/bookmarks'

function createMemoryStorage() {
	const map = new Map<string, string>()
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, val: string) => {
			map.set(key, val)
		},
	}
}

describe('reading bookmarks pure engine', () => {
	it('validates strictly relative same-origin paths and rejects external, script, traversal, or control-char inputs', () => {
		expect(normalizeBookmarkPath('/2026/10005-blog-giscus-comment')).toBe('/2026/10005-blog-giscus-comment')
		expect(normalizeBookmarkPath(' /2026/10001-hello-world/ ')).toBe('/2026/10001-hello-world')

		expect(normalizeBookmarkPath('https://evil.example/post')).toBeNull()
		expect(normalizeBookmarkPath('javascript:alert(1)')).toBeNull()
		expect(normalizeBookmarkPath('//evil.example/post')).toBeNull()
		expect(normalizeBookmarkPath('/2026/../secret')).toBeNull()
		expect(normalizeBookmarkPath('/2026/post?x=1')).toBeNull()
		expect(normalizeBookmarkPath('/2026/post#hash')).toBeNull()
		expect(normalizeBookmarkPath('/2026/bad\u0000path')).toBeNull()
		expect(normalizeBookmarkPath('/2026/has space')).toBeNull()
		// Consecutive whitespace-in-path calls must never suffer stateful /g regex lastIndex bypass
		expect(normalizeBookmarkPath('/bad path with spaces')).toBeNull()
		expect(normalizeBookmarkPath('/a b')).toBeNull()
		expect(sanitizeBookmarksList([
			{ path: '/bad path with spaces', title: 'bad1', savedAt: 10 },
			{ path: '/a b', title: 'bad2', savedAt: 20 },
			{ path: '/2026/valid-post', title: 'ok', savedAt: 30 },
		]).map(item => item.path)).toEqual(['/2026/valid-post'])
		expect(normalizeBookmarkPath(`/${'a'.repeat(210)}`)).toBeNull()
		expect(normalizeBookmarkPath('')).toBeNull()
	})

	it('handles corrupt JSON, SecurityError, QuotaExceededError, deduplication, and 50-item cap gracefully', () => {
		const throwingStorage = {
			getItem: () => {
				throw new Error('SecurityError')
			},
			setItem: () => {
				throw new Error('QuotaExceededError')
			},
		}
		expect(tryReadBookmarks(null)).toEqual({ ok: false, entries: [] })
		expect(tryReadBookmarks(throwingStorage)).toEqual({ ok: false, entries: [] })
		expect(readBookmarks(throwingStorage)).toEqual([])
		expect(writeBookmarks([{ path: '/2026/10001-hello-world', title: 'Hello', savedAt: 1 }], throwingStorage)).toBe(false)

		const corruptStorage = {
			getItem: () => '{broken json',
		}
		expect(readBookmarks(corruptStorage)).toEqual([])

		const oversized = Array.from({ length: MAX_BOOKMARKS + 15 }, (_, idx) => ({
			path: `/2026/post-${idx}`,
			title: `Post ${idx}`,
			savedAt: 1000 + idx,
		}))
		const sanitized = sanitizeBookmarksList([
			...oversized,
			{ path: 'javascript:alert(1)', title: 'bad', savedAt: 999999 },
			{ path: '/2026/post-60', title: 'Duplicate Newer', savedAt: 9000 },
		])
		expect(sanitized.length).toBe(MAX_BOOKMARKS)
		expect(sanitized[0]!.path).toBe('/2026/post-60')
		expect(sanitized[0]!.title).toBe('Duplicate Newer')
		expect(sanitized.some(item => item.path.includes('javascript'))).toBe(false)
	})

	it('toggles bookmarks cleanly, persists to storage, and integrates with filterArchiveArticles', () => {
		const storage = createMemoryStorage()
		const first = toggleBookmark([], {
			path: '/2026/10005-blog-giscus-comment',
			title: 'Giscus 评论系统',
			savedAt: 2000,
		})
		expect(first.bookmarked).toBe(true)
		expect(isBookmarked(first.entries, '/2026/10005-blog-giscus-comment')).toBe(true)
		expect(writeBookmarks(first.entries, storage)).toBe(true)
		expect(storage.getItem(BOOKMARKS_STORAGE_KEY)).toContain('/2026/10005-blog-giscus-comment')

		const loaded = readBookmarks(storage)
		expect(loaded).toHaveLength(1)

		const articles = [
			{ path: '/2026/10005-blog-giscus-comment', title: 'Giscus', categories: ['开发'], tags: ['Nuxt'] },
			{ path: '/2026/10001-hello-world', title: 'Hello World', categories: ['开发'], tags: ['Nuxt'] },
		]
		const savedSet = new Set(loaded.map(item => item.path))
		const onlySaved = filterArchiveArticles(articles, {
			category: '开发',
			bookmarkedOnly: true,
			bookmarkedPaths: savedSet,
		})
		expect(onlySaved.map(a => a.path)).toEqual(['/2026/10005-blog-giscus-comment'])

		const removed = toggleBookmark(loaded, { path: '/2026/10005-blog-giscus-comment' })
		expect(removed.bookmarked).toBe(false)
		expect(removed.entries).toEqual([])
		expect(isBookmarked(removed.entries, '/2026/10005-blog-giscus-comment')).toBe(false)
	})
})
