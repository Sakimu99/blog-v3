import { toInstantString } from './time'

export interface RelatedPostCandidate {
	path?: string
	title?: string
	description?: string
	date?: string
	updated?: string
	published?: string
	categories?: string[]
	tags?: string[]
	type?: string
	hidden?: boolean
	draft?: boolean
}

export interface ScoredRelatedPost<T extends RelatedPostCandidate = RelatedPostCandidate> {
	post: T
	score: number
	sharedTags: string[]
	sharedCategories: string[]
}

export interface SelectRelatedPostsOptions {
	limit?: number
	minScore?: number
	includeDrafts?: boolean
}

const trailingSlashesRe = /\/+$/
const tagWeight = 3
const categoryWeight = 2

export function normalizePostPath(path?: string): string {
	if (!path)
		return ''
	const trimmed = path.trim()
	if (!trimmed)
		return ''
	const stripped = trimmed.replace(trailingSlashesRe, '')
	return stripped || '/'
}

function normalizeTokenSet(items?: string[]): Set<string> {
	const set = new Set<string>()
	if (!Array.isArray(items))
		return set
	for (const item of items) {
		if (typeof item !== 'string')
			continue
		const norm = item.trim().toLowerCase()
		if (norm)
			set.add(norm)
	}
	return set
}

function collectSharedTokens(currentSet: Set<string>, candidateItems?: string[]): string[] {
	if (currentSet.size === 0 || !Array.isArray(candidateItems))
		return []
	const matched: string[] = []
	const seen = new Set<string>()
	for (const raw of candidateItems) {
		if (typeof raw !== 'string')
			continue
		const trimmed = raw.trim()
		const norm = trimmed.toLowerCase()
		if (!norm || seen.has(norm) || !currentSet.has(norm))
			continue
		seen.add(norm)
		matched.push(trimmed)
	}
	return matched
}

function getPostTimestampMs(post: RelatedPostCandidate): number {
	const raw = post.updated || post.published || post.date
	if (!raw)
		return Number.NEGATIVE_INFINITY
	try {
		const ms = Date.parse(toInstantString(raw))
		return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY
	}
	catch {
		return Number.NEGATIVE_INFINITY
	}
}

/**
 * 确定性相关文章推荐排序：
 * 1) 共享标签（+3/项）+ 共享分类（+2/项）得分降序
 * 2) 最新更新/发布时间降序
 * 3) 规范化路径字典序升序（保证同分同时间完全确定）
 * 严格排除当前文章、hidden、draft（默认）与重复路径。
 */
export function selectRelatedPosts<T extends RelatedPostCandidate>(
	current: Pick<RelatedPostCandidate, 'path' | 'categories' | 'tags'>,
	candidates: readonly T[],
	options: SelectRelatedPostsOptions = {},
): Array<ScoredRelatedPost<T>> {
	const limit = Math.max(0, Math.floor(options.limit ?? 3))
	const minScore = options.minScore ?? 0
	const includeDrafts = options.includeDrafts ?? false

	if (limit === 0 || !Array.isArray(candidates) || candidates.length === 0)
		return []

	const currentPath = normalizePostPath(current.path)
	const currentTags = normalizeTokenSet(current.tags)
	const currentCategories = normalizeTokenSet(current.categories)
	const seenPaths = new Set<string>()
	const scored: Array<ScoredRelatedPost<T> & { normalizedPath: string, timestamp: number }> = []

	for (const candidate of candidates) {
		if (!candidate)
			continue
		const normalizedPath = normalizePostPath(candidate.path)
		if (!normalizedPath || normalizedPath === currentPath || seenPaths.has(normalizedPath))
			continue
		if (candidate.hidden === true)
			continue
		if (!includeDrafts && candidate.draft === true)
			continue
		seenPaths.add(normalizedPath)

		const sharedTags = collectSharedTokens(currentTags, candidate.tags)
		const sharedCategories = collectSharedTokens(currentCategories, candidate.categories)
		const score = sharedTags.length * tagWeight + sharedCategories.length * categoryWeight
		if (score < minScore)
			continue

		scored.push({
			post: candidate,
			score,
			sharedTags,
			sharedCategories,
			normalizedPath,
			timestamp: getPostTimestampMs(candidate),
		})
	}

	scored.sort((a, b) => {
		if (b.score !== a.score)
			return b.score - a.score
		if (b.timestamp !== a.timestamp)
			return b.timestamp - a.timestamp
		return a.normalizedPath.localeCompare(b.normalizedPath)
	})

	return scored.slice(0, limit).map(({ post, score, sharedTags, sharedCategories }) => ({
		post,
		score,
		sharedTags,
		sharedCategories,
	}))
}

/** 计算文章阅读进度比例，严格钳位到 [0, 1]。 */
export function computeReadingProgress(scrollY: number, documentHeight: number, viewportHeight: number): number {
	if (!Number.isFinite(scrollY) || !Number.isFinite(documentHeight) || !Number.isFinite(viewportHeight))
		return 0
	const scrollable = documentHeight - viewportHeight
	if (scrollable <= 0)
		return 0
	const ratio = scrollY / scrollable
	if (ratio <= 0)
		return 0
	if (ratio >= 1)
		return 1
	return ratio
}
