import type { ArchiveFilterItem } from '~~/shared/utils/archive-filter'
import { normalizeArchiveToken } from '~~/shared/utils/archive-filter'

export const MAX_ARCHIVE_SELECTED_TAGS = 3

export interface ToggleArchiveTagResult {
	tags: string[]
	limitReached: boolean
}

export function parseArchiveTagList(raw: unknown, maxTags = MAX_ARCHIVE_SELECTED_TAGS): string[] {
	const safeMax = typeof maxTags === 'number' && Number.isFinite(maxTags) && maxTags >= 1
		? Math.min(10, Math.trunc(maxTags))
		: MAX_ARCHIVE_SELECTED_TAGS

	const rawParts: string[] = []
	if (Array.isArray(raw)) {
		for (const item of raw) {
			if (typeof item === 'string')
				rawParts.push(...item.split(','))
		}
	}
	else if (typeof raw === 'string') {
		rawParts.push(...raw.split(','))
	}
	else {
		return []
	}

	const seen = new Set<string>()
	const out: string[] = []
	for (const part of rawParts) {
		const cleaned = normalizeArchiveToken(part)
		if (!cleaned)
			continue
		const lower = cleaned.toLowerCase()
		if (seen.has(lower))
			continue
		seen.add(lower)
		out.push(cleaned)
		if (out.length >= safeMax)
			break
	}
	return out
}

export function serializeArchiveTagList(tags: readonly string[], maxTags = MAX_ARCHIVE_SELECTED_TAGS): string | undefined {
	const cleaned = parseArchiveTagList(tags, maxTags)
	if (cleaned.length === 0)
		return undefined
	return cleaned.join(',')
}

export function hasArchiveTagSelected(tags: readonly string[], candidate: string): boolean {
	const target = normalizeArchiveToken(candidate)?.toLowerCase()
	if (!target)
		return false
	return tags.some(item => normalizeArchiveToken(item)?.toLowerCase() === target)
}

export function toggleArchiveTagSelection(
	currentTags: readonly string[],
	candidate: string,
	maxTags = MAX_ARCHIVE_SELECTED_TAGS,
): ToggleArchiveTagResult {
	const normalizedCurrent = parseArchiveTagList(currentTags, maxTags)
	const cleaned = normalizeArchiveToken(candidate)
	if (!cleaned)
		return { tags: normalizedCurrent, limitReached: false }

	const targetLower = cleaned.toLowerCase()
	const existingIdx = normalizedCurrent.findIndex(item => item.toLowerCase() === targetLower)
	if (existingIdx !== -1) {
		const next = normalizedCurrent.filter((_, idx) => idx !== existingIdx)
		return { tags: next, limitReached: false }
	}

	const safeMax = typeof maxTags === 'number' && Number.isFinite(maxTags) && maxTags >= 1
		? Math.min(10, Math.trunc(maxTags))
		: MAX_ARCHIVE_SELECTED_TAGS

	if (normalizedCurrent.length >= safeMax)
		return { tags: normalizedCurrent, limitReached: true }

	return {
		tags: [...normalizedCurrent, cleaned],
		limitReached: false,
	}
}

export function filterArticlesByTagsIntersection<T extends ArchiveFilterItem>(
	articles: readonly T[],
	selectedTags: readonly string[],
): T[] {
	const normalizedTargets = parseArchiveTagList(selectedTags).map(t => t.toLowerCase())
	if (normalizedTargets.length === 0)
		return [...articles]

	return articles.filter((article) => {
		const articleTagSet = new Set(
			(article.tags ?? [])
				.map(tag => normalizeArchiveToken(tag)?.toLowerCase())
				.filter((tag): tag is string => Boolean(tag)),
		)
		for (const reqTag of normalizedTargets) {
			if (!articleTagSet.has(reqTag))
				return false
		}
		return true
	})
}
