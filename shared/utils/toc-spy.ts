export interface TocLinkLike {
	id: string
	children?: readonly TocLinkLike[]
}

export interface TocHeadingPosition {
	id: string
	top: number
}

export interface ResolveTocHeadingOptions {
	activationOffset?: number
	viewportHeight?: number
	atBottom?: boolean
}

export const DEFAULT_TOC_ACTIVATION_OFFSET = 96

export function flattenTocIds(links: readonly TocLinkLike[] | undefined): string[] {
	if (!links?.length)
		return []
	const out: string[] = []
	const seen = new Set<string>()

	function walk(nodes: readonly TocLinkLike[]) {
		for (const node of nodes) {
			const id = typeof node.id === 'string' ? node.id.trim() : ''
			if (id && !seen.has(id)) {
				seen.add(id)
				out.push(id)
			}
			if (node.children?.length)
				walk(node.children)
		}
	}

	walk(links)
	return out
}

export function resolveActiveTocHeading(
	headings: readonly TocHeadingPosition[],
	options: ResolveTocHeadingOptions = {},
): string | undefined {
	const valid = headings.filter(item => typeof item.id === 'string' && item.id.length > 0 && Number.isFinite(item.top))
	if (valid.length === 0)
		return undefined

	const activationOffset = typeof options.activationOffset === 'number' && Number.isFinite(options.activationOffset)
		? options.activationOffset
		: DEFAULT_TOC_ACTIVATION_OFFSET
	const viewportHeight = typeof options.viewportHeight === 'number' && Number.isFinite(options.viewportHeight)
		? options.viewportHeight
		: 900

	if (options.atBottom) {
		for (let i = valid.length - 1; i >= 0; i--) {
			if (valid[i]!.top <= viewportHeight)
				return valid[i]!.id
		}
		return valid[valid.length - 1]!.id
	}

	let activeId: string | undefined
	for (const item of valid) {
		if (item.top <= activationOffset)
			activeId = item.id
	}

	return activeId
}
