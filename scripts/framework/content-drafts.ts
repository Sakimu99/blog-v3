import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const FRONTMATTER_RE = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/
const DRAFT_TRUE_RE = /^draft\s*:\s*true(?:\s+#.*|\s*)$/m
const MARKDOWN_EXT_RE = /\.(?:md|mdc)$/i

export function isMarkdownDraft(markdown: string): boolean {
	const match = FRONTMATTER_RE.exec(markdown)
	if (!match?.[1])
		return false
	return DRAFT_TRUE_RE.test(match[1])
}

export function findDraftContentPaths(contentDir: string): string[] {
	const drafts: string[] = []

	function walk(currentDir: string) {
		for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
			const fullPath = join(currentDir, entry.name)
			if (entry.isDirectory()) {
				walk(fullPath)
			}
			else if (entry.isFile() && MARKDOWN_EXT_RE.test(entry.name)) {
				const raw = readFileSync(fullPath, 'utf8')
				if (isMarkdownDraft(raw)) {
					drafts.push(relative(contentDir, fullPath).replaceAll('\\', '/'))
				}
			}
		}
	}

	walk(contentDir)
	return drafts.sort()
}
