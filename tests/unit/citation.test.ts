import { describe, expect, it } from 'vitest'
import {
	buildArticleCitations,
	buildAsciiCiteKey,
	CITATION_FORMAT_OPTIONS,
	escapeBibtexValue,
	formatArticleCitation,
	parseCitationDateYmd,
	resolveSafeCitationUrl,
} from '../../shared/utils/citation'

describe('multi-format article citation generator', () => {
	it('generates Markdown, BibTeX, and GB/T 7714 citations with exact metadata and pure ASCII cite key', () => {
		expect(CITATION_FORMAT_OPTIONS.map(o => o.id)).toEqual(['markdown', 'bibtex', 'gbt7714'])

		const bundle = buildArticleCitations({
			title: '给静态博客接入 Giscus 评论系统',
			author: 'Sakimu',
			date: '2026-08-05 10:00:00',
			path: '/2026/10005-blog-giscus-comment',
			siteOrigin: 'https://blog.sakimu.com',
			siteName: 'Sakimu 的博客',
		})

		expect(bundle.url).toBe('https://blog.sakimu.com/2026/10005-blog-giscus-comment')
		expect(bundle.dateYmd).toBe('2026-08-05')
		expect(bundle.citeKey).toMatch(/^[a-z0-9_]+$/)
		expect(bundle.markdown).toBe('[给静态博客接入 Giscus 评论系统](https://blog.sakimu.com/2026/10005-blog-giscus-comment)')
		expect(bundle.bibtex).toContain(`@online{${bundle.citeKey},`)
		expect(bundle.bibtex).toContain('  author = {Sakimu},')
		expect(bundle.bibtex).toContain('  year   = {2026},')
		expect(bundle.bibtex).toContain('  date   = {2026-08-05},')
		expect(bundle.bibtex).toContain('  url    = {https://blog.sakimu.com/2026/10005-blog-giscus-comment},')
		expect(bundle.gbt7714).toBe('Sakimu. 给静态博客接入 Giscus 评论系统[EB/OL]. Sakimu 的博客, 2026-08-05. https://blog.sakimu.com/2026/10005-blog-giscus-comment.')

		expect(formatArticleCitation({ title: 'Test', path: '/a', date: '2026-01-02' }, 'bibtex')).toContain('@online{')
		expect(formatArticleCitation({ title: 'Test', path: '/a', date: '2026-01-02' }, 'gbt7714')).toContain('[EB/OL]')
	})

	it('escapes all BibTeX/LaTeX special characters in a single pass without double-escaping', () => {
		const escaped = escapeBibtexValue('A\\B {C} 100% & #1 $x _y ~z ^2')
		expect(escaped).toBe('A\\textbackslash{}B \\{C\\} 100\\% \\& \\#1 \\$x \\_y \\textasciitilde{}z \\textasciicircum{}2')

		const cite = buildArticleCitations({
			title: 'C++ & 100% {Safe}_Guide \\ $1 ~ ^ #',
			author: '咲梦\x00作者\n',
			path: '/2026/10003-terminal_better_macos',
			date: '2026-07-01',
		})
		expect(cite.bibtex).toContain('C++ \\& 100\\% \\{Safe\\}\\_Guide \\textbackslash{} \\$1 \\textasciitilde{} \\textasciicircum{} \\#')
		expect(cite.citeKey).toBe('sakimu2026_10003_terminal_better_macos')
		expect(buildAsciiCiteKey('中文作者', '', 'https://blog.sakimu.com/中文')).toMatch(/^[a-z0-9_]+$/)
	})

	it('blocks dangerous URL schemes and degrades gracefully when date/author/title are missing or invalid', () => {
		expect(resolveSafeCitationUrl('javascript:alert(1)', 'https://blog.sakimu.com')).toBe('https://blog.sakimu.com/')
		expect(resolveSafeCitationUrl('data:text/html,<script>', 'https://blog.sakimu.com')).toBe('https://blog.sakimu.com/')
		expect(resolveSafeCitationUrl('https://user:pass@blog.sakimu.com/post', 'https://blog.sakimu.com')).toBe('https://blog.sakimu.com/post')
		expect(parseCitationDateYmd('2026-02-30')).toBe('')
		expect(parseCitationDateYmd('not-a-date')).toBe('')

		const minimal = buildArticleCitations({})
		expect(minimal.dateYmd).toBe('')
		expect(minimal.bibtex).not.toContain('year   =')
		expect(minimal.bibtex).not.toContain('date   =')
		expect(minimal.gbt7714).toBe('Sakimu. 无标题文章[EB/OL]. Sakimu 的博客. https://blog.sakimu.com/.')
	})
})
