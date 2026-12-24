export const MAX_COMMAND_QUERY_LENGTH = 80
export const MAX_COMMAND_TOKENS = 8
export const MAX_COMMAND_RESULTS = 8

export interface SearchIndexEntry {
	path: string
	title: string
	description: string
	categories: string[]
	tags: string[]
	published: string
}

export interface HighlightSegment {
	text: string
	hit: boolean
}

export interface CommandSearchResult {
	entry: SearchIndexEntry
	score: number
	tokens: string[]
}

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

export function normalizeCommandQuery(raw: unknown): string {
	if (typeof raw !== 'string')
		return ''
	return stripControlChars(raw)
		.trim()
		.replace(whitespaceRe, ' ')
		.slice(0, MAX_COMMAND_QUERY_LENGTH)
}

export function tokenizeCommandQuery(raw: unknown): string[] {
	const normalized = normalizeCommandQuery(raw).toLowerCase()
	if (!normalized)
		return []
	const seen = new Set<string>()
	const tokens: string[] = []
	for (const part of normalized.split(' ')) {
		if (!part || seen.has(part))
			continue
		seen.add(part)
		tokens.push(part)
		if (tokens.length >= MAX_COMMAND_TOKENS)
			break
	}
	return tokens
}

export function isEditableKeyboardTarget(target: unknown): boolean {
	if (!target || typeof target !== 'object')
		return false
	const el = target as { tagName?: string, isContentEditable?: boolean }
	if (el.isContentEditable)
		return true
	const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : ''
	return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

function compareRecent(a: SearchIndexEntry, b: SearchIndexEntry): number {
	const pubCmp = (b.published || '').localeCompare(a.published || '')
	if (pubCmp !== 0)
		return pubCmp
	return a.path.localeCompare(b.path)
}

export function searchCommandEntries(
	entries: readonly SearchIndexEntry[],
	rawQuery: unknown,
	limit = MAX_COMMAND_RESULTS,
): CommandSearchResult[] {
	const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 50) : MAX_COMMAND_RESULTS
	const normalizedLower = normalizeCommandQuery(rawQuery).toLowerCase()
	const tokens = tokenizeCommandQuery(rawQuery)

	if (tokens.length === 0) {
		return [...entries]
			.sort(compareRecent)
			.slice(0, safeLimit)
			.map(entry => ({ entry, score: 0, tokens: [] }))
	}

	const scored: CommandSearchResult[] = []

	for (const entry of entries) {
		const titleLower = (entry.title || '').toLowerCase()
		const descLower = (entry.description || '').toLowerCase()
		const pathLower = (entry.path || '').toLowerCase()
		const tagsLower = (entry.tags || []).map(t => t.toLowerCase())
		const catsLower = (entry.categories || []).map(c => c.toLowerCase())
		const metaBlob = [...tagsLower, ...catsLower].join('\n')

		let allMatched = true
		let score = 0

		if (titleLower === normalizedLower)
			score += 1000
		else if (titleLower.startsWith(normalizedLower))
			score += 400
		else if (titleLower.includes(normalizedLower))
			score += 240

		for (const token of tokens) {
			let tokenScore = 0
			if (titleLower.includes(token))
				tokenScore += 120
			if (tagsLower.includes(token) || catsLower.includes(token))
				tokenScore += 140
			else if (metaBlob.includes(token))
				tokenScore += 75
			if (descLower.includes(token))
				tokenScore += 35
			if (pathLower.includes(token))
				tokenScore += 20

			if (tokenScore === 0) {
				allMatched = false
				break
			}
			score += tokenScore
		}

		if (allMatched && score > 0)
			scored.push({ entry, score, tokens })
	}

	scored.sort((a, b) => (b.score - a.score) || compareRecent(a.entry, b.entry))
	return scored.slice(0, safeLimit)
}

/**
 * 纯字符串索引扫描分词高亮（零 RegExp 构造，免疫特殊字符与 ReDoS，供纯文本节点 + <mark> 渲染）。
 */
export function splitHighlightSegments(text: string, tokens: readonly string[]): HighlightSegment[] {
	const source = String(text ?? '')
	if (!source)
		return []
	const cleanTokens = [...new Set(
		tokens
			.map(t => String(t ?? '').trim().toLowerCase())
			.filter(Boolean),
	)].sort((a, b) => b.length - a.length)

	if (cleanTokens.length === 0)
		return [{ text: source, hit: false }]

	const lower = source.toLowerCase()
	const spans: Array<[number, number]> = []

	for (const token of cleanTokens) {
		let from = 0
		while (from < lower.length) {
			const idx = lower.indexOf(token, from)
			if (idx === -1)
				break
			spans.push([idx, idx + token.length])
			from = idx + token.length
		}
	}

	if (spans.length === 0)
		return [{ text: source, hit: false }]

	spans.sort((a, b) => (a[0] - b[0]) || (b[1] - a[1]))
	const merged: Array<[number, number]> = []
	for (const [start, end] of spans) {
		const prev = merged.at(-1)
		if (prev && start <= prev[1])
			prev[1] = Math.max(prev[1], end)
		else
			merged.push([start, end])
	}

	const segments: HighlightSegment[] = []
	let cursor = 0
	for (const [start, end] of merged) {
		if (start > cursor)
			segments.push({ text: source.slice(cursor, start), hit: false })
		segments.push({ text: source.slice(start, end), hit: true })
		cursor = end
	}
	if (cursor < source.length)
		segments.push({ text: source.slice(cursor), hit: false })

	return segments
}
