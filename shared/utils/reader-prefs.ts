export type ReaderFontSize = 'normal' | 'large' | 'xlarge'

export interface ReaderFontSizeOption {
	readonly id: ReaderFontSize
	readonly label: string
	readonly cssValue: string
}

export const READER_FONT_SIZE_KEY = 'sakimu.reader.fontSize'

export const READER_FONT_SIZE_OPTIONS: readonly ReaderFontSizeOption[] = [
	{ id: 'normal', label: '标准', cssValue: '1rem' },
	{ id: 'large', label: '偏大', cssValue: '1.1rem' },
	{ id: 'xlarge', label: '大号', cssValue: '1.22rem' },
]

const FONT_SIZE_MAP = new Map<string, ReaderFontSizeOption>(
	READER_FONT_SIZE_OPTIONS.map(opt => [opt.id, opt]),
)

const whitespaceRe = /\s+/g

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

export function normalizeReaderFontSize(raw: unknown): ReaderFontSize {
	if (typeof raw === 'string' && FONT_SIZE_MAP.has(raw))
		return raw as ReaderFontSize
	return 'normal'
}

export function getReaderFontSizeCssValue(size: ReaderFontSize): string {
	return FONT_SIZE_MAP.get(size)?.cssValue ?? '1rem'
}

export function tryReadReaderFontSize(
	storage?: Pick<Storage, 'getItem'> | null,
): { ok: boolean, size: ReaderFontSize } {
	if (!storage || typeof storage.getItem !== 'function')
		return { ok: false, size: 'normal' }
	try {
		return { ok: true, size: normalizeReaderFontSize(storage.getItem(READER_FONT_SIZE_KEY)) }
	}
	catch {
		return { ok: false, size: 'normal' }
	}
}

export function readReaderFontSize(storage?: Pick<Storage, 'getItem'> | null): ReaderFontSize {
	return tryReadReaderFontSize(storage).size
}

export function writeReaderFontSize(
	size: ReaderFontSize,
	storage?: Pick<Storage, 'setItem'> | null,
): boolean {
	const safe = normalizeReaderFontSize(size)
	if (!storage || typeof storage.setItem !== 'function')
		return false
	try {
		storage.setItem(READER_FONT_SIZE_KEY, safe)
		return true
	}
	catch {
		return false
	}
}

export function escapeMarkdownLinkLabel(raw: string): string {
	const cleaned = stripControlChars(String(raw ?? ''))
		.replace(whitespaceRe, ' ')
		.trim()
	if (!cleaned)
		return '无标题文章'
	return cleaned
		.replaceAll('\\', '\\\\')
		.replaceAll('[', '\\[')
		.replaceAll(']', '\\]')
		.replaceAll('<', '\\<')
		.replaceAll('>', '\\>')
		.replaceAll('`', '\\`')
}

export function buildCanonicalArticleUrl(pathOrUrl: string, siteOrigin: string): string {
	const fallbackOrigin = siteOrigin.trim() || 'https://blog.sakimu.com'
	try {
		const url = new URL(pathOrUrl || '/', fallbackOrigin)
		if (url.protocol !== 'http:' && url.protocol !== 'https:')
			return new URL('/', fallbackOrigin).href
		return url.href
	}
	catch {
		return fallbackOrigin
	}
}

export function buildMarkdownCitation(title: string, pathOrUrl: string, siteOrigin: string): string {
	const label = escapeMarkdownLinkLabel(title)
	const safeUrl = buildCanonicalArticleUrl(pathOrUrl, siteOrigin)
		.replaceAll('(', '%28')
		.replaceAll(')', '%29')
	return `[${label}](${safeUrl})`
}
