import { Buffer } from 'node:buffer'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { verifyGeneratedOutput } from '~~/scripts/framework/verify-generated'

function createValidSiteFixture() {
	const dir = mkdtempSync(join(tmpdir(), 'blog-verify-'))
	mkdirSync(join(dir, '_nuxt'), { recursive: true })
	mkdirSync(join(dir, 'assets/bg'), { recursive: true })
	mkdirSync(join(dir, 'assets/share'), { recursive: true })
	mkdirSync(join(dir, 'fonts'), { recursive: true })

	writeFileSync(join(dir, 'assets/bg/yuki-1280.webp'), Buffer.alloc(1024))
	writeFileSync(join(dir, 'assets/bg/yuki-640.webp'), Buffer.alloc(512))
	writeFileSync(join(dir, 'assets/bg/kurisu-640.webp'), Buffer.alloc(512))
	writeFileSync(join(dir, 'assets/share/default.jpg'), Buffer.alloc(1024))
	writeFileSync(join(dir, 'assets/share/cover-post.jpg'), Buffer.alloc(1024))
	writeFileSync(join(dir, 'fonts/InterVariable-latin.woff2'), Buffer.alloc(256))
	writeFileSync(join(dir, 'fonts/JetBrainsMono-latin.woff2'), Buffer.alloc(256))
	writeFileSync(join(dir, '_nuxt/entry.test.js'), 'console.log("ok")')
	writeFileSync(join(dir, '_nuxt/entry.test.css'), '@font-face{src:url(../fonts/InterVariable-latin.woff2)}@font-face{src:url(../fonts/JetBrainsMono-latin.woff2)}@media print{body{color:#000}}@media (prefers-reduced-motion:reduce){*{animation-duration:.01ms}}')

	const pageHtml = (route: string, og: string, extra = '') => `<!doctype html><html><head>
<link rel="icon" href="https://q.qlogo.cn/headimg_dl?dst_uin=2811363539&spec=5">
<link rel="alternate" type="application/feed+json" href="/feed.json">
<link rel="canonical" href="https://blog.sakimu.com${route}">
<link rel="preload" as="image" href="/assets/bg/yuki-1280.webp" media="not all and (max-width: 768px)">
<link rel="preload" as="image" href="/assets/bg/yuki-640.webp" media="(max-width: 768px)">
<meta property="og:url" content="https://blog.sakimu.com${route}">
<meta property="og:image" content="${og}">
<meta name="twitter:image" content="${og}">
<script type="module" src="/_nuxt/entry.test.js"></script>
</head><body>
<a href="#main-content" class="skip-link">Skip</a>
<button type="button" class="search-btn">Search</button>
<main id="main-content"><h1>Title</h1><img src="/a.png" alt="ok"></main>${extra}
</body></html>`

	writeFileSync(join(dir, 'index.html'), pageHtml('/', 'https://blog.sakimu.com/assets/share/default.jpg'))
	for (const route of ['archive', 'link', 'servers', 'tools'])
		writeFileSync(join(dir, `${route}.html`), pageHtml(`/${route}`, 'https://blog.sakimu.com/assets/share/default.jpg'))

	mkdirSync(join(dir, '2026'), { recursive: true })
	for (const slug of ['10001-hello-world', '10004-weixin-hermes-bot', '10005-blog-giscus-comment']) {
		mkdirSync(join(dir, '2026', slug), { recursive: true })
		writeFileSync(
			join(dir, '2026', slug, 'index.html'),
			pageHtml(
				`/2026/${slug}`,
				'https://blog.sakimu.com/assets/share/cover-post.jpg',
				'<meta property="article:published_time" content="2026-08-01T18:30:00.000Z"><script type="application/ld+json">{"@type":"BlogPosting"}</script><aside id="blog-aside"><ol><li><a href="#sec">Sec</a></li></ol></aside>',
			),
		)
	}

	writeFileSync(
		join(dir, 'sitemap.xml'),
		`<urlset>
<url><loc>https://blog.sakimu.com/</loc><lastmod>2026-08-02</lastmod></url>
<url><loc>https://blog.sakimu.com/archive</loc><lastmod>2026-08-02</lastmod></url>
</urlset>`,
	)
	writeFileSync(
		join(dir, 'robots.txt'),
		'User-agent: *\nDisallow: /preview\nSitemap: https://blog.sakimu.com/sitemap.xml\n',
	)
	writeFileSync(join(dir, '404.html'), '<!doctype html><html><head><meta name="robots" content="noindex, nofollow"></head><body><h1>404</h1></body></html>')
	writeFileSync(
		join(dir, '_headers'),
		'/*\n  X-Content-Type-Options: nosniff\n/search-index.json\n  Content-Type: application/json; charset=utf-8\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: public, max-age=3600, stale-while-revalidate=86400\n/api/*\n  X-Robots-Tag: noindex, nofollow\n/api/search.json\n  Cache-Control: public, max-age=3600\n/preview\n  X-Robots-Tag: noindex, nofollow\n/preview/*\n  X-Robots-Tag: noindex, nofollow\n/404.html\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n',
	)
	writeFileSync(
		join(dir, 'atom.xml'),
		`<feed xmlns="http://www.w3.org/2005/Atom"><entry><updated>2026-08-01T18:30:00.000Z</updated><content><![CDATA[<img src="https://blog.sakimu.com/assets/share/cover-post.jpg" />]]></content></entry></feed>`,
	)
	writeFileSync(
		join(dir, 'feed.json'),
		JSON.stringify({
			version: 'https://jsonfeed.org/version/1.1',
			title: 'Sakimu',
			home_page_url: 'https://blog.sakimu.com/',
			feed_url: 'https://blog.sakimu.com/feed.json',
			items: [
				{
					id: 'https://blog.sakimu.com/2026/10001-hello-world',
					url: 'https://blog.sakimu.com/2026/10001-hello-world',
					title: 'Hello World',
					content_html: '<p>Hello</p>',
					image: 'https://blog.sakimu.com/assets/share/cover-post.jpg',
					date_modified: '2026-08-01T18:30:00.000Z',
				},
			],
		}),
	)
	writeFileSync(
		join(dir, 'zhilu.opml'),
		`<opml version="2.0"><head><dateCreated>Thu, 30 Apr 2026 16:00:00 GMT</dateCreated><dateModified>Tue, 10 Nov 2026 16:00:00 GMT</dateModified></head><body/></opml>`,
	)
	mkdirSync(join(dir, 'api'), { recursive: true })
	writeFileSync(
		join(dir, 'api/search.json'),
		JSON.stringify([{ id: '/2026/10001-hello-world', title: 'Hello', titles: [], level: 1, content: 'hi' }]),
	)
	writeFileSync(
		join(dir, 'search-index.json'),
		JSON.stringify([
			{
				path: '/2026/10001-hello-world',
				title: 'Hello World',
				description: 'Hello',
				categories: ['随笔'],
				tags: ['Nuxt'],
				published: '2026-08-01',
			},
		]),
	)
	return dir
}

describe('verify-generated invariants', () => {
	it('passes on a valid generated site (supporting both .html and /index.html)', () => {
		const dir = createValidSiteFixture()
		try {
			expect(verifyGeneratedOutput(dir)).toEqual([])
		}
		finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	it('catches stale bg/font links, sitemap double-escape, SSR TOC regression, and a11y bugs', () => {
		const dir = createValidSiteFixture()
		try {
			writeFileSync(join(dir, 'index.html'), '<html><head><link href="https://rsms.me/inter/inter.css"><script type="module" src="/_nuxt/entry.test.js"></script></head><body><h1>A</h1><h1>B</h1><div class="search-btn"></div><img src="/x.png">Yuki.webp</body></html>')
			writeFileSync(join(dir, 'sitemap.xml'), '<urlset><image:loc>a&amp;amp;b</image:loc></urlset>')
			writeFileSync(join(dir, '2026/10001-hello-world/index.html'), '<a href="#main-content" class="skip-link"></a><meta property="og:image" content="https://blog.sakimu.com/assets/share/cover-post.jpg"><meta name="twitter:image" content="x"><h1>P</h1><aside id="blog-aside"><p class="no-toc">暂无目录信息</p></aside>')

			const errors = verifyGeneratedOutput(dir)
			expect(errors.some(e => e.includes('Yuki.webp'))).toBe(true)
			expect(errors.some(e => e.includes('third-party font'))).toBe(true)
			expect(errors.some(e => e.includes('&amp;amp;'))).toBe(true)
			expect(errors.some(e => e.includes('exactly 1 <h1>'))).toBe(true)
			expect(errors.some(e => e.includes('<img> without alt'))).toBe(true)
			expect(errors.some(e => e.includes('SSR TOC prerender'))).toBe(true)
		}
		finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	it('catches oversized cover/blog images, 4x IPX variants, orphan kurisu_back.jpg, and #blog-root CSS regression', () => {
		const dir = createValidSiteFixture()
		try {
			mkdirSync(join(dir, 'assets/cover'), { recursive: true })
			mkdirSync(join(dir, '_ipx/w_2688&f_avif,webp/assets/cover'), { recursive: true })
			writeFileSync(join(dir, 'assets/cover/huge.png'), Buffer.alloc(200 * 1024))
			writeFileSync(join(dir, 'assets/kurisu_back.jpg'), Buffer.alloc(1024))
			writeFileSync(join(dir, '_ipx/w_2688&f_avif,webp/assets/cover/huge.png'), Buffer.alloc(90 * 1024))
			writeFileSync(join(dir, '_nuxt/entry.test.css'), '@font-face{src:url(../fonts/InterVariable-latin.woff2)}@font-face{src:url(../fonts/JetBrainsMono-latin.woff2)}#blog-root>:not(.site-scene,#modals-host){position:relative}')

			const errors = verifyGeneratedOutput(dir)
			expect(errors.some(e => e.includes('Content image exceeds budget'))).toBe(true)
			expect(errors.some(e => e.includes('Overscaled 4x IPX variant'))).toBe(true)
			expect(errors.some(e => e.includes('Rendered IPX image exceeds budget'))).toBe(true)
			expect(errors.some(e => e.includes('kurisu_back.jpg'))).toBe(true)
			expect(errors.some(e => e.includes('#blog-panel'))).toBe(true)
		}
		finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	it('catches dead sitemap URLs, broken robots.txt, missing 404.html, and missing local favicon', () => {
		const dir = createValidSiteFixture()
		try {
			writeFileSync(
				join(dir, 'sitemap.xml'),
				`<urlset>
<url><loc>https://blog.sakimu.com/</loc><lastmod>2026-08-02</lastmod></url>
<url><loc>https://blog.sakimu.com/archive</loc><lastmod>2026-08-02</lastmod></url>
<url><loc>https://blog.sakimu.com/nonexistent-page</loc></url>
</urlset>`,
			)
			writeFileSync(join(dir, 'robots.txt'), 'User-agent: *\nAllow: /\n')
			rmSync(join(dir, '404.html'))
			writeFileSync(
				join(dir, 'index.html'),
				'<!doctype html><html><head><link rel="icon" href="/assets/missing-icon.svg"><link rel="preload" as="image" href="/assets/bg/yuki-1280.webp"><link rel="preload" as="image" href="/assets/bg/yuki-640.webp"><meta property="og:image" content="https://blog.sakimu.com/assets/share/default.jpg"><meta name="twitter:image" content="https://blog.sakimu.com/assets/share/default.jpg"><script type="module" src="/_nuxt/entry.test.js"></script></head><body><a href="#main-content" class="skip-link">Skip</a><main id="main-content"><h1>Title</h1></main></body></html>',
			)

			const errors = verifyGeneratedOutput(dir)
			expect(errors.some(e => e.includes('does not resolve to generated HTML'))).toBe(true)
			expect(errors.some(e => e.includes('robots.txt is missing Sitemap'))).toBe(true)
			expect(errors.some(e => e.includes('robots.txt is missing Disallow: /preview'))).toBe(true)
			expect(errors.some(e => e.includes('Missing generated 404.html'))).toBe(true)
			expect(errors.some(e => e.includes('local favicon missing on disk'))).toBe(true)
		}
		finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	it('catches canonical/og:url drift, missing local og:image, 404 canonical, untyped buttons, and duplicate _headers', () => {
		const dir = createValidSiteFixture()
		try {
			writeFileSync(
				join(dir, 'archive.html'),
				'<!doctype html><html><head><link rel="canonical" href="https://blog.sakimu.com/wrong"><meta property="og:url" content="https://blog.sakimu.com/wrong"><meta property="og:image" content="https://blog.sakimu.com/assets/share/missing.jpg"><meta name="twitter:image" content="https://blog.sakimu.com/assets/share/missing.jpg"></head><body><a href="#main-content" class="skip-link">Skip</a><button class="oops">Click</button><main id="main-content"><h1>Archive</h1></main></body></html>',
			)
			writeFileSync(
				join(dir, '404.html'),
				'<!doctype html><html><head><link rel="canonical" href="https://blog.sakimu.com/404.html"></head><body><h1>404</h1></body></html>',
			)
			writeFileSync(
				join(dir, '_headers'),
				'/api/*\n  X-Robots-Tag: noindex, nofollow\n/api/search.json\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: public, max-age=3600\n/404.html\n  X-Robots-Tag: noindex, nofollow\n',
			)

			const errors = verifyGeneratedOutput(dir)
			expect(errors.some(e => e.includes('Route /archive canonical'))).toBe(true)
			expect(errors.some(e => e.includes('Route /archive og:url'))).toBe(true)
			expect(errors.some(e => e.includes('Route /archive og:image asset missing on disk'))).toBe(true)
			expect(errors.some(e => e.includes('Route /archive has <button> without explicit type'))).toBe(true)
			expect(errors.some(e => e.includes('404.html is missing noindex'))).toBe(true)
			expect(errors.some(e => e.includes('404.html should not emit a canonical'))).toBe(true)
			expect(errors.some(e => e.includes('_headers duplicates x-robots-tag on /api/search.json'))).toBe(true)
			expect(errors.some(e => e.includes('_headers must set Cache-Control: no-store on /404.html'))).toBe(true)
		}
		finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	it('catches invalid or draft-leaking feed.json and missing JSON Feed link', () => {
		const dir = createValidSiteFixture()
		try {
			writeFileSync(
				join(dir, 'feed.json'),
				JSON.stringify({
					version: 'https://jsonfeed.org/version/1',
					title: 'Sakimu',
					home_page_url: 'https://blog.sakimu.com/',
					feed_url: 'https://blog.sakimu.com/feed.json',
					items: [
						{
							id: 'https://blog.sakimu.com/2026/00001-example',
							url: 'https://blog.sakimu.com/2026/00001-example',
							title: 'Draft',
							content_html: '<img src="/assets/cover/raw.png" />',
							date_modified: '2026-08-01T18:30:00.000Z',
						},
					],
				}),
			)

			const errors = verifyGeneratedOutput(dir)
			expect(errors.some(e => e.includes('feed.json has unexpected version'))).toBe(true)
			expect(errors.some(e => e.includes('feed.json leaked draft/hidden post 00001-example'))).toBe(true)
			expect(errors.some(e => e.includes('feed.json embeds raw /assets/cover/ image'))).toBe(true)
		}
		finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	it('catches invalid or draft-leaking search-index.json', () => {
		const dir = createValidSiteFixture()
		try {
			writeFileSync(
				join(dir, 'search-index.json'),
				JSON.stringify([
					{
						path: '/2026/00001-example',
						title: 'Draft Leak',
						description: '',
						categories: [],
						tags: [],
						published: '2026-08-01',
					},
					{
						path: 'bad-path',
						title: '',
					},
				]),
			)

			const errors = verifyGeneratedOutput(dir)
			expect(errors.some(e => e.includes('search-index.json leaked draft/hidden post'))).toBe(true)
			expect(errors.some(e => e.includes('search-index.json item missing required fields'))).toBe(true)
		}
		finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})
