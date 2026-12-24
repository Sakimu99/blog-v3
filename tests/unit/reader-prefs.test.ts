import { describe, expect, it } from 'vitest'
import {
	buildCanonicalArticleUrl,
	buildMarkdownCitation,
	escapeMarkdownLinkLabel,
	getReaderFontSizeCssValue,
	getReaderLineHeightCssValue,
	normalizeReaderFocusMode,
	normalizeReaderFontSize,
	normalizeReaderLineHeight,
	READER_FOCUS_MODE_KEY,
	READER_FONT_SIZE_KEY,
	READER_LINE_HEIGHT_KEY,
	readReaderFocusMode,
	readReaderFontSize,
	readReaderLineHeight,
	tryReadReaderFocusMode,
	tryReadReaderLineHeight,
	writeReaderFocusMode,
	writeReaderFontSize,
	writeReaderLineHeight,
} from '~~/shared/utils/reader-prefs'

describe('reader font-size preference & markdown citation utils', () => {
	it('whitelists valid font sizes and maps them to deterministic CSS values', () => {
		expect(normalizeReaderFontSize('normal')).toBe('normal')
		expect(normalizeReaderFontSize('large')).toBe('large')
		expect(normalizeReaderFontSize('xlarge')).toBe('xlarge')
		expect(normalizeReaderFontSize('99px')).toBe('normal')
		expect(normalizeReaderFontSize(null)).toBe('normal')

		expect(getReaderFontSizeCssValue('normal')).toBe('1rem')
		expect(getReaderFontSizeCssValue('large')).toBe('1.1rem')
		expect(getReaderFontSizeCssValue('xlarge')).toBe('1.22rem')
	})

	it('reads and writes localStorage safely and survives corrupt values or SecurityError throws', () => {
		const bag = new Map<string, string>()
		const storage = {
			getItem: (key: string) => bag.get(key) ?? null,
			setItem: (key: string, val: string) => { bag.set(key, val) },
		}

		expect(readReaderFontSize(storage)).toBe('normal')
		expect(writeReaderFontSize('large', storage)).toBe(true)
		expect(bag.get(READER_FONT_SIZE_KEY)).toBe('large')
		expect(readReaderFontSize(storage)).toBe('large')

		// Corrupt storage value falls back cleanly
		bag.set(READER_FONT_SIZE_KEY, 'malicious-value')
		expect(readReaderFontSize(storage)).toBe('normal')

		// Throwing storage (private browsing SecurityError) never throws
		const brokenStorage = {
			getItem: () => { throw new Error('SecurityError') },
			setItem: () => { throw new Error('QuotaExceededError') },
		}
		expect(readReaderFontSize(brokenStorage)).toBe('normal')
		expect(writeReaderFontSize('xlarge', brokenStorage)).toBe(false)
	})

	it('escapes special markdown/HTML characters in titles and builds safe canonical markdown citations', () => {
		expect(escapeMarkdownLinkLabel('Blog [V3] <script>`code`\\n\t  title')).toBe('Blog \\[V3\\] \\<script\\>\\`code\\`\\\\n title')
		expect(escapeMarkdownLinkLabel('   ')).toBe('无标题文章')

		expect(buildCanonicalArticleUrl('/2026/10005-blog-giscus-comment', 'https://blog.sakimu.com'))
			.toBe('https://blog.sakimu.com/2026/10005-blog-giscus-comment')
		expect(buildCanonicalArticleUrl('javascript:alert(1)', 'https://blog.sakimu.com'))
			.toBe('https://blog.sakimu.com/')

		expect(buildMarkdownCitation('迁移到 [Giscus] 实战', '/2026/10005-(demo)', 'https://blog.sakimu.com'))
			.toBe('[迁移到 \\[Giscus\\] 实战](https://blog.sakimu.com/2026/10005-%28demo%29)')
	})

	it('whitelists valid line heights and persists safely across normal, corrupt, and restricted storage', () => {
		expect(normalizeReaderLineHeight('compact')).toBe('compact')
		expect(normalizeReaderLineHeight('normal')).toBe('normal')
		expect(normalizeReaderLineHeight('relaxed')).toBe('relaxed')
		expect(normalizeReaderLineHeight('3.5')).toBe('normal')
		expect(normalizeReaderLineHeight(undefined)).toBe('normal')

		expect(getReaderLineHeightCssValue('compact')).toBe('1.6')
		expect(getReaderLineHeightCssValue('normal')).toBe('1.8')
		expect(getReaderLineHeightCssValue('relaxed')).toBe('2.05')

		const bag = new Map<string, string>()
		const storage = {
			getItem: (key: string) => bag.get(key) ?? null,
			setItem: (key: string, val: string) => { bag.set(key, val) },
		}

		expect(readReaderLineHeight(storage)).toBe('normal')
		expect(writeReaderLineHeight('relaxed', storage)).toBe(true)
		expect(bag.get(READER_LINE_HEIGHT_KEY)).toBe('relaxed')
		expect(tryReadReaderLineHeight(storage)).toEqual({ ok: true, lineHeight: 'relaxed' })

		bag.set(READER_LINE_HEIGHT_KEY, 'calc(100px)')
		expect(readReaderLineHeight(storage)).toBe('normal')

		const brokenStorage = {
			getItem: () => { throw new Error('SecurityError') },
			setItem: () => { throw new Error('QuotaExceededError') },
		}
		expect(tryReadReaderLineHeight(brokenStorage)).toEqual({ ok: false, lineHeight: 'normal' })
		expect(writeReaderLineHeight('compact', brokenStorage)).toBe(false)
	})

	it('normalizes and persists focus mode safely under normal, corrupt, and restricted storage', () => {
		expect(normalizeReaderFocusMode(true)).toBe(true)
		expect(normalizeReaderFocusMode('true')).toBe(true)
		expect(normalizeReaderFocusMode('1')).toBe(true)
		expect(normalizeReaderFocusMode(false)).toBe(false)
		expect(normalizeReaderFocusMode('false')).toBe(false)
		expect(normalizeReaderFocusMode('yes')).toBe(false)
		expect(normalizeReaderFocusMode(null)).toBe(false)

		const bag = new Map<string, string>()
		const storage = {
			getItem: (key: string) => bag.get(key) ?? null,
			setItem: (key: string, val: string) => { bag.set(key, val) },
		}

		expect(readReaderFocusMode(storage)).toBe(false)
		expect(writeReaderFocusMode(true, storage)).toBe(true)
		expect(bag.get(READER_FOCUS_MODE_KEY)).toBe('true')
		expect(tryReadReaderFocusMode(storage)).toEqual({ ok: true, focusMode: true })

		bag.set(READER_FOCUS_MODE_KEY, 'corrupt')
		expect(readReaderFocusMode(storage)).toBe(false)

		const brokenStorage = {
			getItem: () => { throw new Error('SecurityError') },
			setItem: () => { throw new Error('QuotaExceededError') },
		}
		expect(tryReadReaderFocusMode(brokenStorage)).toEqual({ ok: false, focusMode: false })
		expect(writeReaderFocusMode(true, brokenStorage)).toBe(false)
	})
})
