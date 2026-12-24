import type { SearchIndexEntry } from '~~/shared/utils/command-search'
import { isContentHidden } from '~~/shared/utils/content'
import { toInstantString } from '~~/shared/utils/time'

export interface RawPostForSearchIndex {
	path?: string
	title?: string
	description?: string
	categories?: unknown
	tags?: unknown
	date?: string | Date
	updated?: string | Date
	draft?: boolean
	hidden?: boolean
}

function toStringList(value: unknown): string[] {
	if (!Array.isArray(value))
		return []
	const out: string[] = []
	const seen = new Set<string>()
	for (const item of value) {
		if (typeof item !== 'string')
			continue
		const trimmed = item.trim()
		if (!trimmed || seen.has(trimmed))
			continue
		seen.add(trimmed)
		out.push(trimmed)
	}
	return out
}

export function buildPublicSearchIndex(posts: readonly RawPostForSearchIndex[]): SearchIndexEntry[] {
	const items: SearchIndexEntry[] = []

	for (const post of posts) {
		if (!post || isContentHidden(post.hidden, post.draft))
			continue
		const path = typeof post.path === 'string' ? post.path.trim() : ''
		const title = typeof post.title === 'string' ? post.title.trim() : ''
		if (!path || !title)
			continue

		const description = typeof post.description === 'string' ? post.description.trim() : ''
		const rawDate = post.date || post.updated
		const published = rawDate ? (toInstantString(rawDate) ?? '') : ''

		items.push({
			path,
			title,
			description,
			categories: toStringList(post.categories),
			tags: toStringList(post.tags),
			published,
		})
	}

	items.sort((a, b) => (b.published || '').localeCompare(a.published || '') || a.path.localeCompare(b.path))
	return items
}
