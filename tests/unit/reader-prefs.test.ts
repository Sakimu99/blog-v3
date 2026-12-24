import { describe, expect, it } from 'vitest'
import {
	buildCanonicalArticleUrl,
	buildMarkdownCitation,
	escapeMarkdownLinkLabel,
	getReaderFontSizeCssValue,
	normalizeReaderFontSize,
	READER_FONT_SIZE_KEY,
	readReaderFontSize,
	writeReaderFontSize,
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
})
