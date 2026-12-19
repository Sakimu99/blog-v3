import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findDraftContentPaths, isMarkdownDraft } from '~~/scripts/framework/content-drafts'

describe('content-drafts', () => {
	it('detects draft: true in YAML frontmatter only', () => {
		expect(isMarkdownDraft('---\ntitle: Demo\ndraft: true\n---\nBody')).toBe(true)
		expect(isMarkdownDraft('---\r\ntitle: Demo\r\ndraft: true # unpublished\r\n---\r\nBody')).toBe(true)
		expect(isMarkdownDraft('---\ntitle: Published\ndraft: false\n---\nBody')).toBe(false)
		expect(isMarkdownDraft('---\ntitle: Commented\n# draft: true\n---\nBody')).toBe(false)
		expect(isMarkdownDraft('---\ntitle: BodyMentionsDraft\n---\ndraft: true\n')).toBe(false)
		expect(isMarkdownDraft('# No frontmatter\ndraft: true\n')).toBe(false)
	})

	it('finds only draft markdown files with POSIX relative paths', () => {
		const dir = mkdtempSync(join(tmpdir(), 'blog-drafts-test-'))
		try {
			mkdirSync(join(dir, 'posts', '2026'), { recursive: true })
			writeFileSync(join(dir, 'link.md'), '---\ntitle: Link\n---\nHello')
			writeFileSync(join(dir, 'posts', '2026', 'draft-a.md'), '---\ntitle: A\ndraft: true\n---\nSecret')
			writeFileSync(join(dir, 'posts', '2026', 'published.md'), '---\ntitle: B\ndraft: false\n---\nPublic')
			writeFileSync(join(dir, 'posts', '2026', 'draft-b.mdc'), '---\ntitle: C\ndraft: true\n---\nSecret')

			expect(findDraftContentPaths(dir)).toEqual([
				'posts/2026/draft-a.md',
				'posts/2026/draft-b.mdc',
			])
		}
		finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})
