import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { extractPublishedDate, findLatestPublishedDate } from '~~/scripts/framework/sitemap-lastmod'

describe('sitemap-lastmod', () => {
	it('prefers updated over date and skips draft/hidden posts', () => {
		expect(extractPublishedDate('---\ndate: 2026-05-01 10:00:00\nupdated: 2026-08-02 02:30:00\n---\n')).toBe('2026-08-02')
		expect(extractPublishedDate('---\ndate: 2026-05-01\n---\n')).toBe('2026-05-01')
		expect(extractPublishedDate('---\ndate: 2026-09-01\ndraft: true\n---\n')).toBeUndefined()
		expect(extractPublishedDate('---\ndate: 2026-09-01\nhidden: true\n---\n')).toBeUndefined()
		expect(extractPublishedDate('# no frontmatter')).toBeUndefined()
	})

	it('finds the latest published post date recursively', () => {
		const root = mkdtempSync(join(tmpdir(), 'blog-lastmod-'))
		try {
			mkdirSync(join(root, '2026'), { recursive: true })
			writeFileSync(join(root, '2026', 'a.md'), '---\ndate: 2026-05-05\n---\n')
			writeFileSync(join(root, '2026', 'b.md'), '---\ndate: 2026-06-01\nupdated: 2026-08-02 02:30:00\n---\n')
			writeFileSync(join(root, '2026', 'draft.md'), '---\ndate: 2026-12-31\ndraft: true\n---\n')
			writeFileSync(join(root, '2026', 'hidden.md'), '---\ndate: 2026-12-31\nhidden: true\n---\n')
			expect(findLatestPublishedDate(root)).toBe('2026-08-02')
		}
		finally {
			rmSync(root, { recursive: true, force: true })
		}
	})
})
