import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const FRONTMATTER_RE = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/
const EXCLUDED_FLAG_RE = /^(?:draft|hidden)\s*:\s*true(?:\s+#.*|\s*)$/m
const UPDATED_RE = /^updated\s*:\s*['"]?(\d{4}-\d{2}-\d{2})/m
const PUBLISHED_RE = /^published\s*:\s*['"]?(\d{4}-\d{2}-\d{2})/m
const DATE_RE = /^date\s*:\s*['"]?(\d{4}-\d{2}-\d{2})/m
const MARKDOWN_EXT_RE = /\.(?:md|mdc)$/i

export function extractPublishedDate(markdown: string): string | undefined {
	const match = FRONTMATTER_RE.exec(markdown)
	const fm = match?.[1]
	if (!fm || EXCLUDED_FLAG_RE.test(fm))
		return undefined
	return (UPDATED_RE.exec(fm) ?? PUBLISHED_RE.exec(fm) ?? DATE_RE.exec(fm))?.[1]
}

/** 扫描已发布文章目录，返回最新的 YYYY-MM-DD 日期，用于首页与归档页的 sitemap lastmod。 */
export function findLatestPublishedDate(postsDir: string): string | undefined {
	let latest: string | undefined

	function walk(currentDir: string) {
		for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
			const fullPath = join(currentDir, entry.name)
			if (entry.isDirectory()) {
				walk(fullPath)
			}
			else if (entry.isFile() && MARKDOWN_EXT_RE.test(entry.name)) {
				const date = extractPublishedDate(readFileSync(fullPath, 'utf8'))
				if (date && (!latest || date > latest))
					latest = date
			}
		}
	}

	walk(postsDir)
	return latest
}
