import type { ReadingNoteEntry } from '~~/shared/utils/reading-notes'
import { buildCanonicalArticleUrl, escapeMarkdownLinkLabel } from '~~/shared/utils/reader-prefs'
import { normalizeNotePath, sanitizeNoteText, sanitizeNoteTitle } from '~~/shared/utils/reading-notes'

export const MAX_NOTE_EXCERPT_CHARS = 180
export const MAX_NOTE_QUERY_CHARS = 80
export const MAX_NOTEBOOK_EXPORT_BYTES = 131_072
export const STUDY_NOTEBOOK_FILENAME = 'sakimu-study-notebook.md'

export interface StudyNotebookMarkdownOptions {
	siteOrigin?: string
	siteTitle?: string
	query?: string
	titleLookup?: ReadonlyMap<string, string>
	maxBytes?: number
}

export interface StudyNotebookMarkdownResult {
	markdown: string
	count: number
	byteLength: number
	truncated: boolean
	filename: string
}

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

function clampUtf8CodePoints(text: string, maxBytes: number): { text: string, byteLength: number, truncated: boolean } {
	const encoder = new TextEncoder()
	const rawBytes = encoder.encode(text)
	if (rawBytes.byteLength <= maxBytes)
		return { text, byteLength: rawBytes.byteLength, truncated: false }

	const suffix = '\n\n> （已按 128 KiB 上限安全截断）\n'
	const suffixBytes = encoder.encode(suffix).byteLength
	const budget = Math.max(0, maxBytes - suffixBytes)
	let used = 0
	let out = ''
	for (const ch of text) {
		const chBytes = encoder.encode(ch).byteLength
		if (used + chBytes > budget)
			break
		out += ch
		used += chBytes
	}
	const finalText = `${out.trimEnd()}${suffix}`
	return {
		text: finalText,
		byteLength: encoder.encode(finalText).byteLength,
		truncated: true,
	}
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

export function filterStudyNotes(
	entries: readonly ReadingNoteEntry[],
	rawQuery: unknown = '',
	titleLookup?: ReadonlyMap<string, string>,
): ReadingNoteEntry[] {
	if (!Array.isArray(entries) || entries.length === 0)
		return []

	const queryText = typeof rawQuery === 'string'
		? rawQuery.trim().slice(0, MAX_NOTE_QUERY_CHARS).toLowerCase()
		: ''
	const tokens = queryText ? queryText.split(whitespaceRunRe).filter(Boolean) : []
	if (tokens.length === 0)
		return [...entries]

	return entries.filter((entry) => {
		const normPath = normalizeNotePath(entry?.path)
		if (!normPath)
			return false
		const resolvedTitle = titleLookup?.get(normPath) || entry.title || ''
		const haystack = `${resolvedTitle}\n${normPath}\n${entry.content || ''}`.toLowerCase()
		return tokens.every(token => haystack.includes(token))
	})
}

export function buildStudyNotebookMarkdown(
	entries: readonly ReadingNoteEntry[],
	options: StudyNotebookMarkdownOptions = {},
): StudyNotebookMarkdownResult {
	const siteOrigin = options.siteOrigin || 'https://blog.sakimu.com'
	const siteTitle = escapeMarkdownText(sanitizeNoteTitle(options.siteTitle || 'Sakimu Blog') || 'Sakimu Blog')
	const queryLabel = typeof options.query === 'string'
		? escapeMarkdownText(sanitizeNoteTitle(options.query.slice(0, MAX_NOTE_QUERY_CHARS)))
		: ''
	const capBytes = typeof options.maxBytes === 'number' && Number.isFinite(options.maxBytes) && options.maxBytes >= 256
		? Math.min(Math.trunc(options.maxBytes), MAX_NOTEBOOK_EXPORT_BYTES)
		: MAX_NOTEBOOK_EXPORT_BYTES

	const cleanEntries: Array<{ path: string, title: string, content: string }> = []
	const seen = new Set<string>()
	for (const entry of Array.isArray(entries) ? entries : []) {
		const normPath = normalizeNotePath(entry?.path)
		if (!normPath || seen.has(normPath))
			continue
		const content = sanitizeNoteText(entry?.content)
		if (!content)
			continue
		seen.add(normPath)
		const resolvedTitle = options.titleLookup?.get(normPath) || entry.title || normPath
		cleanEntries.push({
			path: normPath,
			title: resolvedTitle,
			content,
		})
	}

	const lines: string[] = [
		`# ${siteTitle} · 个人学习笔记本`,
		'',
		`- 收录篇数：${cleanEntries.length} 篇`,
	]
	if (queryLabel)
		lines.push(`- 检索条件：${queryLabel}`)
	lines.push('')

	if (cleanEntries.length === 0) {
		lines.push('> 当前暂无可导出的学习笔记。')
		const emptyClamped = clampUtf8CodePoints(`${lines.join('\n')}\n`, capBytes)
		return {
			markdown: emptyClamped.text,
			count: 0,
			byteLength: emptyClamped.byteLength,
			truncated: emptyClamped.truncated,
			filename: STUDY_NOTEBOOK_FILENAME,
		}
	}

	for (let i = 0; i < cleanEntries.length; i += 1) {
		const item = cleanEntries[i]!
		const safeLabel = escapeMarkdownLinkLabel(item.title)
		const safeUrl = buildCanonicalArticleUrl(item.path, siteOrigin)
			.replaceAll('(', '%28')
			.replaceAll(')', '%29')
		lines.push(`## ${i + 1}. [${safeLabel}](${safeUrl})`)
		lines.push('')
		for (const noteLine of item.content.split('\n'))
			lines.push(`> ${escapeMarkdownText(noteLine)}`)
		lines.push('')
	}

	const clamped = clampUtf8CodePoints(`${lines.join('\n')}\n`, capBytes)
	return {
		markdown: clamped.text,
		count: cleanEntries.length,
		byteLength: clamped.byteLength,
		truncated: clamped.truncated,
		filename: STUDY_NOTEBOOK_FILENAME,
	}
}
