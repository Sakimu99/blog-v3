import { buildCanonicalArticleUrl, escapeMarkdownLinkLabel } from './reader-prefs'

export type CitationFormat = 'markdown' | 'bibtex' | 'gbt7714'

export interface CitationFormatOption {
	readonly id: CitationFormat
	readonly label: string
}

export const CITATION_FORMAT_OPTIONS: readonly CitationFormatOption[] = [
	{ id: 'markdown', label: 'Markdown' },
	{ id: 'bibtex', label: 'BibTeX' },
	{ id: 'gbt7714', label: 'GB/T 7714' },
]

export interface CitationInput {
	title?: string
	author?: string
	date?: string | Date
	path?: string
	url?: string
	siteOrigin?: string
	siteName?: string
}

export interface CitationBundle {
	url: string
	dateYmd: string
	citeKey: string
	markdown: string
	bibtex: string
	gbt7714: string
}

const whitespaceRe = /\s+/g
const ymdPrefixRe = /^(\d{4})-(\d{2})-(\d{2})/
const nonAsciiAlnumRe = /[^a-z0-9]+/g
const edgeUnderscoreRe = /^_+|_+$/g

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

function cleanField(raw: unknown, fallback: string, maxChars = 200): string {
	if (typeof raw !== 'string')
		return fallback
	const cleaned = stripControlChars(raw).replace(whitespaceRe, ' ').trim().slice(0, maxChars)
	return cleaned || fallback
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
	if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31)
		return false
	const probe = new Date(Date.UTC(year, month - 1, day))
	return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

export function parseCitationDateYmd(rawDate?: string | Date): string {
	if (!rawDate)
		return ''
	if (typeof rawDate === 'string') {
		const trimmed = rawDate.trim()
		const match = ymdPrefixRe.exec(trimmed)
		if (match) {
			const year = Number(match[1])
			const month = Number(match[2])
			const day = Number(match[3])
			if (isValidCalendarDate(year, month, day))
				return `${match[1]}-${match[2]}-${match[3]}`
			return ''
		}
		const parsed = new Date(trimmed)
		if (Number.isNaN(parsed.getTime()))
			return ''
		return formatDateInShanghai(parsed)
	}
	if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime()))
		return formatDateInShanghai(rawDate)
	return ''
}

function formatDateInShanghai(date: Date): string {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Asia/Shanghai',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).formatToParts(date)
	const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
	const y = get('year')
	const m = get('month')
	const d = get('day')
	return (y && m && d) ? `${y}-${m}-${d}` : ''
}

export function resolveSafeCitationUrl(pathOrUrl?: string, siteOrigin?: string): string {
	const rawOrigin = typeof siteOrigin === 'string' && siteOrigin.trim() ? siteOrigin.trim() : 'https://blog.sakimu.com'
	let safeOrigin = 'https://blog.sakimu.com'
	try {
		const parsedOrigin = new URL(rawOrigin)
		if (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:')
			safeOrigin = `${parsedOrigin.protocol}//${parsedOrigin.host}`
	}
	catch {
		// 使用默认可信站点域名
	}

	const rawTarget = typeof pathOrUrl === 'string' ? stripControlChars(pathOrUrl).trim() : ''
	if (!rawTarget)
		return `${safeOrigin}/`

	const candidate = buildCanonicalArticleUrl(rawTarget, safeOrigin)
	try {
		const parsed = new URL(candidate)
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
			return `${safeOrigin}/`
		parsed.username = ''
		parsed.password = ''
		return parsed.href
	}
	catch {
		return `${safeOrigin}/`
	}
}

/**
 * 单遍转义 BibTeX / LaTeX 特殊字符（避免二次转义花括号与反斜杠）。
 */
export function escapeBibtexValue(raw: string): string {
	const cleaned = stripControlChars(String(raw ?? '')).replace(whitespaceRe, ' ').trim()
	let out = ''
	for (let i = 0; i < cleaned.length; i++) {
		const ch = cleaned[i]!
		switch (ch) {
			case '\\':
				out += '\\textbackslash{}'
				break
			case '{':
				out += '\\{'
				break
			case '}':
				out += '\\}'
				break
			case '%':
				out += '\\%'
				break
			case '&':
				out += '\\&'
				break
			case '#':
				out += '\\#'
				break
			case '$':
				out += '\\$'
				break
			case '_':
				out += '\\_'
				break
			case '~':
				out += '\\textasciitilde{}'
				break
			case '^':
				out += '\\textasciicircum{}'
				break
			default:
				out += ch
		}
	}
	return out
}

export function buildAsciiCiteKey(author: string, dateYmd: string, safeUrl: string): string {
	const authorSlug = author
		.toLowerCase()
		.replace(nonAsciiAlnumRe, '_')
		.replace(edgeUnderscoreRe, '')
		.slice(0, 16) || 'sakimu'
	const year = dateYmd ? dateYmd.slice(0, 4) : 'nd'
	let pathSlug = 'post'
	try {
		const pathname = new URL(safeUrl).pathname
		const segments = pathname.split('/').filter(Boolean)
		const lastSeg = segments[segments.length - 1] || 'post'
		const cleanedSlug = lastSeg
			.toLowerCase()
			.replace(nonAsciiAlnumRe, '_')
			.replace(edgeUnderscoreRe, '')
			.slice(0, 32)
		if (cleanedSlug)
			pathSlug = cleanedSlug
	}
	catch {
		pathSlug = 'post'
	}
	return `${authorSlug}${year}_${pathSlug}`
}

export function buildArticleCitations(input: CitationInput = {}): CitationBundle {
	const title = cleanField(input.title, '无标题文章', 180)
	const author = cleanField(input.author, 'Sakimu', 80)
	const siteName = cleanField(input.siteName, 'Sakimu 的博客', 100)
	const url = resolveSafeCitationUrl(input.url || input.path, input.siteOrigin)
	const dateYmd = parseCitationDateYmd(input.date)
	const citeKey = buildAsciiCiteKey(author, dateYmd, url)

	const safeMdUrl = url.replaceAll('(', '%28').replaceAll(')', '%29')
	const markdown = `[${escapeMarkdownLinkLabel(title)}](${safeMdUrl})`

	const bibLines = [
		`@online{${citeKey},`,
		`  author = {${escapeBibtexValue(author)}},`,
		`  title  = {${escapeBibtexValue(title)}},`,
	]
	if (dateYmd) {
		bibLines.push(`  year   = {${dateYmd.slice(0, 4)}},`)
		bibLines.push(`  date   = {${dateYmd}},`)
	}
	bibLines.push(`  url    = {${escapeBibtexValue(url)}},`)
	bibLines.push(`  note   = {${escapeBibtexValue(siteName)}}`)
	bibLines.push('}')
	const bibtex = bibLines.join('\n')

	const gbt7714 = dateYmd
		? `${author}. ${title}[EB/OL]. ${siteName}, ${dateYmd}. ${url}.`
		: `${author}. ${title}[EB/OL]. ${siteName}. ${url}.`

	return {
		url,
		dateYmd,
		citeKey,
		markdown,
		bibtex,
		gbt7714,
	}
}

export function formatArticleCitation(input: CitationInput, format: CitationFormat = 'markdown'): string {
	const bundle = buildArticleCitations(input)
	if (format === 'bibtex')
		return bundle.bibtex
	if (format === 'gbt7714')
		return bundle.gbt7714
	return bundle.markdown
}
