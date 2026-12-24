import { buildCanonicalArticleUrl, escapeMarkdownLinkLabel } from '~~/shared/utils/reader-prefs'
import { sanitizeNoteText } from '~~/shared/utils/reading-notes'

export const MAX_NOTE_EXCERPT_CHARS = 180

const whitespaceRunRe = /\s+/g

function escapeMarkdownText(input: string): string {
	return input
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('|', '\\|')
		.replaceAll('`', '\\`')
		.replaceAll('[', '\\[')
		.replaceAll(']', '\\]')
}

export function buildReadingNoteExcerpt(rawContent: unknown, maxChars = MAX_NOTE_EXCERPT_CHARS): string {
	const safe = sanitizeNoteText(rawContent)
	if (!safe)
		return ''
	const singleLine = safe.replace(whitespaceRunRe, ' ').trim()
	if (!singleLine)
		return ''
	const cap = typeof maxChars === 'number' && Number.isFinite(maxChars) && maxChars > 0
		? Math.trunc(maxChars)
		: MAX_NOTE_EXCERPT_CHARS
	const chars = Array.from(singleLine)
	const bounded = chars.length > cap
		? `${chars.slice(0, Math.max(1, cap - 1)).join('').trimEnd()}…`
		: singleLine
	return escapeMarkdownText(bounded)
}

export function formatArticleNoteMarkdown(input: {
	title?: string
	path?: string
	content: unknown
	siteOrigin?: string
}): string {
	const safeContent = sanitizeNoteText(input.content)
	if (!safeContent)
		return ''
	const label = escapeMarkdownLinkLabel(input.title || input.path || '无标题文章')
	const url = buildCanonicalArticleUrl(input.path || '/', input.siteOrigin || 'https://blog.sakimu.com')
		.replaceAll('(', '%28')
		.replaceAll(')', '%29')
	const quotedLines = safeContent
		.split('\n')
		.map(line => `> ${escapeMarkdownText(line)}`)
	return `## 学习笔记 · [${label}](${url})\n\n${quotedLines.join('\n')}\n`
}
