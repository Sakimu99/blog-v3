export const MAX_ARCHIVE_QUERY_LENGTH = 80

export interface ArchiveFilterItem {
	title?: string
	description?: string
	path?: string
	categories?: readonly string[]
	tags?: readonly string[]
}

export interface ArchiveFilterCriteria {
	category?: string
	tag?: string
	query?: string
	bookmarkedOnly?: boolean
	bookmarkedPaths?: ReadonlySet<string>
}

export interface ArchiveFacetCount {
	name: string
	count: number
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

export function normalizeArchiveQuery(raw: unknown): string {
	const value = Array.isArray(raw) ? raw[0] : raw
	if (typeof value !== 'string')
		return ''
	return stripControlChars(value)
		.trim()
		.replace(whitespaceRe, ' ')
		.slice(0, MAX_ARCHIVE_QUERY_LENGTH)
}

export function normalizeArchiveToken(raw: unknown): string | undefined {
	const cleaned = normalizeArchiveQuery(raw)
	return cleaned || undefined
}

function sortFacetMap(counts: Map<string, number>): ArchiveFacetCount[] {
	return [...counts.entries()]
		.map(([name, count]) => ({ name, count }))
		.sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name, 'zh-CN'))
}

export function extractArchiveFacets(articles: readonly ArchiveFilterItem[]): {
	categories: ArchiveFacetCount[]
	tags: ArchiveFacetCount[]
} {
	const categoryCounts = new Map<string, number>()
	const tagCounts = new Map<string, number>()

	for (const article of articles) {
		const primaryCategory = normalizeArchiveToken(article.categories?.[0])
		if (primaryCategory)
			categoryCounts.set(primaryCategory, (categoryCounts.get(primaryCategory) ?? 0) + 1)

		const seenTags = new Set<string>()
		for (const rawTag of article.tags ?? []) {
			const tag = normalizeArchiveToken(rawTag)
			if (!tag || seenTags.has(tag))
				continue
			seenTags.add(tag)
			tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
		}
	}

	return {
		categories: sortFacetMap(categoryCounts),
		tags: sortFacetMap(tagCounts),
	}
}

export function filterArchiveArticles<T extends ArchiveFilterItem>(
	articles: readonly T[],
	criteria: ArchiveFilterCriteria = {},
): T[] {
	const targetCategory = normalizeArchiveToken(criteria.category)
	const targetTag = normalizeArchiveToken(criteria.tag)?.toLowerCase()
	const normalizedQuery = normalizeArchiveQuery(criteria.query)
	const tokens = normalizedQuery
		? normalizedQuery.toLowerCase().split(' ').filter(Boolean)
		: []

	return articles.filter((article) => {
		if (criteria.bookmarkedOnly) {
			const articlePath = typeof article.path === 'string' ? article.path.trim() : ''
			if (!articlePath || !criteria.bookmarkedPaths?.has(articlePath))
				return false
		}

		if (targetCategory) {
			const primary = normalizeArchiveToken(article.categories?.[0])
			const hasCategory = primary === targetCategory
				|| (article.categories ?? []).some(cat => normalizeArchiveToken(cat) === targetCategory)
			if (!hasCategory)
				return false
		}

		if (targetTag) {
			const hasTag = (article.tags ?? []).some(tag => normalizeArchiveToken(tag)?.toLowerCase() === targetTag)
			if (!hasTag)
				return false
		}

		if (tokens.length > 0) {
			const haystack = [
				article.title ?? '',
				article.description ?? '',
				...(article.categories ?? []),
				...(article.tags ?? []),
				article.path ?? '',
			].join('\n').toLowerCase()

			for (const token of tokens) {
				if (!haystack.includes(token))
					return false
			}
		}

		return true
	})
}

export function parseArchiveQueryParams(rawQuery: Record<string, unknown> = {}): {
	category: string | undefined
	tag: string | undefined
	query: string
} {
	return {
		category: normalizeArchiveToken(rawQuery.category),
		tag: normalizeArchiveToken(rawQuery.tag),
		query: normalizeArchiveQuery(rawQuery.q),
	}
}

export function buildArchiveQueryParams(criteria: ArchiveFilterCriteria = {}): Record<string, string> {
	const next: Record<string, string> = {}
	const category = normalizeArchiveToken(criteria.category)
	const tag = normalizeArchiveToken(criteria.tag)
	const query = normalizeArchiveQuery(criteria.query)
	if (category)
		next.category = category
	if (tag)
		next.tag = tag
	if (query)
		next.q = query
	return next
}
