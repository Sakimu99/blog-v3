import { normalizePostPath } from './related-posts'
import { toInstantString } from './time'

export interface AdjacentPostCandidate {
	path?: string
	stem?: string
	title?: string
	date?: string
	published?: string
	type?: string
	hidden?: boolean
	draft?: boolean
}

export interface AdjacentPostsResult<T extends AdjacentPostCandidate = AdjacentPostCandidate> {
	newer: T | null
	older: T | null
}

export interface SelectAdjacentPostsOptions {
	includeDrafts?: boolean
}

export interface ReadingMetaResult {
	words: number
	cjkChars: number
	latinWords: number
	minutes: number
	label: string
}

export interface EstimateReadingOptions {
	cjkPerMinute?: number
	latinPerMinute?: number
}

const cjkCharRe = /[\u3400-\u4DBF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/g
const latinWordRe = /[A-Z0-9]+(?:['’-][A-Z0-9]+)*/gi
const htmlTagRe = /<[^>]+>/g
const mdLinkUrlRe = /\[([^\]]*)\]\([^)]*\)/g

function hasControlChar(value: string): boolean {
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i)
		if (code <= 0x1F || code === 0x7F)
			return true
	}
	return false
}

function getPublishedTimestampMs(post: AdjacentPostCandidate): number {
	const raw = post.published || post.date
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
 * 确定性文章上下篇导航计算：
 * - 严格排除非文章页（stem 存在且不以 posts/ 开头）、hidden、draft（默认）与重复路径
 * - 按发布时间倒序（最新在前），同时间按规范化路径升序稳定 tie-break
 * - 返回 newer（更新一篇）与 older（更早一篇）
 */
export function selectAdjacentPosts<T extends AdjacentPostCandidate>(
	currentPath: string,
	candidates: readonly T[],
	options: SelectAdjacentPostsOptions = {},
): AdjacentPostsResult<T> {
	const targetPath = normalizePostPath(currentPath)
	if (!targetPath || !Array.isArray(candidates) || candidates.length === 0)
		return { newer: null, older: null }

	const includeDrafts = options.includeDrafts ?? false
	const seen = new Set<string>()
	const eligible: Array<{ post: T, normalizedPath: string, timestamp: number }> = []

	for (const candidate of candidates) {
		if (!candidate)
			continue
		if (candidate.stem !== undefined && !candidate.stem.startsWith('posts/'))
			continue
		if (candidate.hidden === true)
			continue
		if (!includeDrafts && candidate.draft === true)
			continue
		const normalizedPath = normalizePostPath(candidate.path)
		if (!normalizedPath || seen.has(normalizedPath))
			continue
		seen.add(normalizedPath)
		eligible.push({
			post: candidate,
			normalizedPath,
			timestamp: getPublishedTimestampMs(candidate),
		})
	}

	eligible.sort((a, b) => {
		if (b.timestamp !== a.timestamp)
			return b.timestamp - a.timestamp
		return a.normalizedPath.localeCompare(b.normalizedPath)
	})

	const index = eligible.findIndex(item => item.normalizedPath === targetPath)
	if (index === -1)
		return { newer: null, older: null }

	return {
		newer: index > 0 ? (eligible[index - 1]?.post ?? null) : null,
		older: index < eligible.length - 1 ? (eligible[index + 1]?.post ?? null) : null,
	}
}

/**
 * 中英混排字数与阅读时长估算：
 * - 中日韩字符按单字计数（默认 320 字/分钟）
 * - 英文/数字词组按词计数（默认 200 词/分钟）
 */
export function estimateReadingMeta(rawText: string, options: EstimateReadingOptions = {}): ReadingMetaResult {
	if (typeof rawText !== 'string' || !rawText.trim()) {
		return { words: 0, cjkChars: 0, latinWords: 0, minutes: 0, label: '不足 1 分钟' }
	}

	const cjkPerMinute = options.cjkPerMinute && options.cjkPerMinute > 0 ? options.cjkPerMinute : 320
	const latinPerMinute = options.latinPerMinute && options.latinPerMinute > 0 ? options.latinPerMinute : 200

	const cleaned = rawText
		.replace(mdLinkUrlRe, '$1')
		.replace(htmlTagRe, ' ')

	const cjkMatches = cleaned.match(cjkCharRe)
	const cjkChars = cjkMatches ? cjkMatches.length : 0
	const withoutCjk = cleaned.replace(cjkCharRe, ' ')
	const latinMatches = withoutCjk.match(latinWordRe)
	const latinWords = latinMatches ? latinMatches.length : 0
	const words = cjkChars + latinWords

	if (words === 0)
		return { words: 0, cjkChars: 0, latinWords: 0, minutes: 0, label: '不足 1 分钟' }

	const minutes = Math.max(1, Math.ceil(cjkChars / cjkPerMinute + latinWords / latinPerMinute))
	return {
		words,
		cjkChars,
		latinWords,
		minutes,
		label: `约 ${minutes} 分钟`,
	}
}

/** 由已有字数（如 remark-reading-time 输出）计算展示用阅读分钟数。 */
export function estimateMinutesFromWords(words?: number, wordsPerMinute = 300): number {
	if (typeof words !== 'number' || !Number.isFinite(words) || words <= 0)
		return 0
	const rate = wordsPerMinute > 0 ? wordsPerMinute : 300
	return Math.max(1, Math.ceil(words / rate))
}

/** 构造安全的标题锚点绝对链接；遇到空 id 或含控制字符时返回空串。 */
export function buildHeadingPermalink(origin: string, pathname: string, id?: string): string {
	if (typeof id !== 'string')
		return ''
	const cleanId = id.trim()
	if (!cleanId || hasControlChar(cleanId))
		return ''
	try {
		const base = new URL(origin || 'https://blog.sakimu.com')
		if (base.protocol !== 'http:' && base.protocol !== 'https:')
			return ''
		const target = new URL(pathname || '/', base)
		target.search = ''
		target.hash = encodeURIComponent(cleanId)
		return target.href
	}
	catch {
		return ''
	}
}
