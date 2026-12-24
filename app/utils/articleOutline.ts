export const MIN_OUTLINE_HEADINGS = 2

export interface ArticleOutlineHeading {
	id?: string
	text?: string
	depth?: number
	children?: readonly ArticleOutlineHeading[]
}

export interface FlatOutlineHeading {
	id: string
	text: string
	depth: 2 | 3
}

const outlineWhitespaceRe = /\s+/g
const urlHashSuffixRe = /#.*$/

function stripOutlineControlChars(raw: string): string {
	let out = ''
	for (let i = 0; i < raw.length; i += 1) {
		const code = raw.charCodeAt(i)
		if (code === 10 || code === 13 || code === 9)
			out += ' '
		else if ((code >= 0 && code <= 31) || code === 127)
			continue
		else
			out += raw[i]
	}
	return out.replace(outlineWhitespaceRe, ' ').trim()
}

export function escapeOutlineMarkdownText(raw: string): string {
	return stripOutlineControlChars(raw)
		.replaceAll('\\', '\\\\')
		.replaceAll('[', '\\[')
		.replaceAll(']', '\\]')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('`', '\\`')
}

export function flattenArticleHeadings(
	links?: readonly ArticleOutlineHeading[],
): FlatOutlineHeading[] {
	if (!Array.isArray(links) || links.length === 0)
		return []

	const result: FlatOutlineHeading[] = []

	function walk(nodes: readonly ArticleOutlineHeading[], depthGuard: number) {
		if (depthGuard > 6)
			return
		for (const node of nodes) {
			if (!node || typeof node !== 'object')
				continue
			const depth = node.depth
			const id = typeof node.id === 'string' ? stripOutlineControlChars(node.id) : ''
			const text = typeof node.text === 'string' ? stripOutlineControlChars(node.text) : ''
			if ((depth === 2 || depth === 3) && id && text) {
				result.push({ id, text, depth })
			}
			if (Array.isArray(node.children) && node.children.length > 0) {
				walk(node.children, depthGuard + 1)
			}
		}
	}

	walk(links, 0)
	return result
}

export function buildArticleOutlineMarkdown(
	title: string,
	url: string,
	headings?: readonly ArticleOutlineHeading[],
): string {
	const flat = flattenArticleHeadings(headings)
	if (flat.length === 0)
		return ''

	const safeTitle = escapeOutlineMarkdownText(typeof title === 'string' ? title : '') || '文章目录大纲'
	const cleanUrl = typeof url === 'string' ? stripOutlineControlChars(url).replace(urlHashSuffixRe, '') : ''

	const lines: string[] = [
		`# ${safeTitle}`,
		'',
	]
	if (cleanUrl) {
		lines.push(`> 原文链接：${cleanUrl}`, '')
	}

	for (const heading of flat) {
		const indent = heading.depth === 3 ? '  ' : ''
		const label = escapeOutlineMarkdownText(heading.text)
		const href = cleanUrl
			? `${cleanUrl}#${encodeURIComponent(heading.id)}`
			: `#${encodeURIComponent(heading.id)}`
		lines.push(`${indent}- [ ] [${label}](${href})`)
	}

	return lines.join('\n')
}
