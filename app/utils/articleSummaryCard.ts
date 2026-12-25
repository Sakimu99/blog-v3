import { buildCanonicalArticleUrl } from '~~/shared/utils/reader-prefs'

export const MAX_SHARE_TITLE_CHARS = 120
export const MAX_SHARE_DESCRIPTION_CHARS = 220
export const MAX_SHARE_NOTE_CHARS = 140
export const MAX_SHARE_TAGS = 5
export const MAX_SHARE_BRIEF_BYTES = 2048

export interface ArticleShareBriefInput {
	title?: string
	description?: string
	path?: string
	readingMinutes?: number
	tags?: readonly string[]
	categories?: readonly string[]
	siteOrigin?: string
	siteTitle?: string
}

export interface ArticleShareBriefOptions {
	noteExcerpt?: unknown
	maxBytes?: number
}

export interface ArticleShareBriefResult {
	text: string
	url: string
	hasNoteExcerpt: boolean
	byteLength: number
	truncated: boolean
}

const whitespaceRe = /\s+/g
const invisibleFormatRe = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g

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

export function sanitizeShareInlineText(raw: unknown, maxChars: number): string {
	if (typeof raw !== 'string')
		return ''
	const cleaned = stripControlChars(raw)
		.replace(invisibleFormatRe, '')
		.replace(whitespaceRe, ' ')
		.trim()
	if (!cleaned)
		return ''
	const cap = typeof maxChars === 'number' && Number.isFinite(maxChars) && maxChars > 0
		? Math.trunc(maxChars)
		: 120
	const chars = Array.from(cleaned)
	const bounded = chars.length > cap
		? `${chars.slice(0, Math.max(1, cap - 1)).join('').trimEnd()}…`
		: cleaned
	return bounded
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
}

function clampUtf8CodePoints(text: string, maxBytes: number): { text: string, byteLength: number, truncated: boolean } {
	const encoder = new TextEncoder()
	const fullBytes = encoder.encode(text).byteLength
	if (fullBytes <= maxBytes)
		return { text, byteLength: fullBytes, truncated: false }

	const ellipsis = '…'
	const ellipsisBytes = encoder.encode(ellipsis).byteLength
	const budget = Math.max(0, maxBytes - ellipsisBytes)
	let used = 0
	let out = ''
	for (const ch of text) {
		const chBytes = encoder.encode(ch).byteLength
		if (used + chBytes > budget)
			break
		out += ch
		used += chBytes
	}
	const finalText = `${out.trimEnd()}${ellipsis}`
	return {
		text: finalText,
		byteLength: encoder.encode(finalText).byteLength,
		truncated: true,
	}
}

export function buildArticleShareBrief(
	article: ArticleShareBriefInput,
	options: ArticleShareBriefOptions = {},
): ArticleShareBriefResult {
	const title = sanitizeShareInlineText(article?.title, MAX_SHARE_TITLE_CHARS) || '无标题文章'
	const description = sanitizeShareInlineText(article?.description, MAX_SHARE_DESCRIPTION_CHARS)
	const siteTitle = sanitizeShareInlineText(article?.siteTitle, 60)
	const url = buildCanonicalArticleUrl(article?.path || '/', article?.siteOrigin || 'https://blog.sakimu.com')

	const metaParts: string[] = []
	const minutes = article?.readingMinutes
	if (typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0)
		metaParts.push(`预计阅读 ${Math.max(1, Math.ceil(minutes))} 分钟`)

	const primaryCategory = sanitizeShareInlineText(article?.categories?.[0], 40)
	if (primaryCategory)
		metaParts.push(`分类：${primaryCategory}`)

	const tagTokens: string[] = []
	const seenTags = new Set<string>()
	for (const rawTag of article?.tags ?? []) {
		const cleanTag = sanitizeShareInlineText(rawTag, 32).replaceAll('#', '')
		if (!cleanTag)
			continue
		const key = cleanTag.toLowerCase()
		if (seenTags.has(key))
			continue
		seenTags.add(key)
		tagTokens.push(`#${cleanTag}`)
		if (tagTokens.length >= MAX_SHARE_TAGS)
			break
	}
	if (tagTokens.length > 0)
		metaParts.push(tagTokens.join(' '))

	const noteExcerpt = sanitizeShareInlineText(options.noteExcerpt, MAX_SHARE_NOTE_CHARS)
	const hasNoteExcerpt = Boolean(noteExcerpt)

	const lines: string[] = [
		siteTitle ? `【${title}】— ${siteTitle}` : `【${title}】`,
	]
	if (description)
		lines.push(`摘要：${description}`)
	if (metaParts.length > 0)
		lines.push(metaParts.join(' · '))
	if (hasNoteExcerpt)
		lines.push(`笔记摘录：${noteExcerpt}`)
	lines.push(`全文链接：${url}`)

	const rawCap = options.maxBytes
	const capBytes = typeof rawCap === 'number' && Number.isFinite(rawCap) && rawCap >= 128
		? Math.min(Math.trunc(rawCap), MAX_SHARE_BRIEF_BYTES)
		: MAX_SHARE_BRIEF_BYTES

	const clamped = clampUtf8CodePoints(lines.join('\n'), capBytes)
	return {
		text: clamped.text,
		url,
		hasNoteExcerpt,
		byteLength: clamped.byteLength,
		truncated: clamped.truncated,
	}
}
