export function isContentHidden(hidden?: boolean, draft?: boolean) {
	return hidden || (draft && !import.meta.dev)
}

const katexClassPattern = /(?:^|\s)(?:katex|math-inline|math-display)(?:\s|$)/

function nodeHasKatex(node: unknown): boolean {
	if (!Array.isArray(node))
		return false

	const props = node[1]
	if (props && typeof props === 'object' && !Array.isArray(props)) {
		const record = props as Record<string, unknown>
		const classes = record.class ?? record.className
		if (typeof classes === 'string' && katexClassPattern.test(classes))
			return true
		if (Array.isArray(classes) && classes.some(c => typeof c === 'string' && katexClassPattern.test(c)))
			return true
	}

	for (let i = 2; i < node.length; i++) {
		if (nodeHasKatex(node[i]))
			return true
	}
	return false
}

/** 检测 Nuxt Content minimark 正文 AST 中是否包含 KaTeX 数学公式节点。 */
export function hasKatexContent(body: unknown): boolean {
	if (!body || typeof body !== 'object')
		return false
	const value = (body as { value?: unknown }).value
	return Array.isArray(value) && value.some(nodeHasKatex)
}
