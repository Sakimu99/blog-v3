import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync } from 'node:zlib'

export interface VerifyOptions {
	maxEntryRawBytes?: number
	maxEntryBrotliBytes?: number
	maxShareImageBytes?: number
	maxContentImageBytes?: number
	maxIpxImageBytes?: number
	/** 需要校验 SSR TOC 预渲染的已发布文章路由 */
	postRoutes?: string[]
}

const defaultPostRoutes = [
	'/2026/10001-hello-world',
	'/2026/10004-weixin-hermes-bot',
	'/2026/10005-blog-giscus-comment',
]

const defaultPageRoutes = ['/', '/archive', '/link', '/servers', '/tools']

const entryModuleRe = /<script type="module" src="\/_nuxt\/([^"]+)"/
const nuxtCssLinkRe = /<link rel="stylesheet" href="\/_nuxt\/[^"]+\.css"/g
const forbiddenHomeExtRe = /https?:\/\/(?:rsms\.me|fonts\.googleapis\.cn|fonts\.gstatic\.cn|lib\.baomitu\.com|api\.iconify\.design)/
const imgTagRe = /<img\b[^>]*>/gi
const imgAltAttrRe = /\balt(?:\s*=|[\s/>])/i
const h1OpenRe = /<h1\b/gi
const targetBlankAnchorRe = /<a\s[^>]*target="_blank"[^>]*>/gi
const asideTocRe = /<aside\s[^>]*id="blog-aside"[^>]*>([\s\S]*?)<\/aside>/i
const homeLastmodRe = /<loc>https:\/\/blog\.sakimu\.com\/<\/loc>\s*<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/
const archiveLastmodRe = /<loc>https:\/\/blog\.sakimu\.com\/archive<\/loc>\s*<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/
const siteOrigin = 'https://blog.sakimu.com'
const sitemapLocRe = /<loc>([^<]+)<\/loc>/g
const iconLinkTagRe = /<link\s[^>]*\brel="[^"]*\bicon\b[^"]*"[^>]*>/i
const jsonFeedLinkTagRe = /<link\s[^>]*\brel="alternate"[^>]*\btype="application\/feed\+json"[^>]*>/i
const canonicalLinkTagRe = /<link\s[^>]*\brel="canonical"[^>]*>/i
const ogUrlMetaTagRe = /<meta\s[^>]*\bproperty="og:url"[^>]*>/i
const ogImageMetaTagRe = /<meta\s[^>]*\bproperty="og:image"[^>]*>/i
const twitterImageMetaTagRe = /<meta\s[^>]*\bname="twitter:image"[^>]*>/i
const robotsMetaTagRe = /<meta\s[^>]*\bname="robots"[^>]*>/i
const hrefAttrRe = /\bhref="([^"]+)"/i
const contentAttrRe = /\bcontent="([^"]+)"/i
const buttonOpenTagRe = /<button\b[^>]*>/gi
const buttonTypeAttrRe = /\btype="(?:button|submit|reset)"/i
const leadingSlashesRe = /^\/+/
const atomEntryRe = /<entry>[\s\S]*?<\/entry>/g
const headerLineSplitRe = /\r?\n/
const indentedLineRe = /^\s/
const regexSpecialCharsRe = /[.+?^${}()|[\]\\]/g
const wildcardStarRe = /\*/g
const queryOrHashRe = /[?#].*$/

const sampleHeaderPaths = [
	'/',
	'/archive',
	'/assets/bg/yuki-1280.webp',
	'/fonts/InterVariable-latin.woff2',
	'/_ipx/w_480/test.webp',
	'/atom.xml',
	'/feed.json',
	'/zhilu.opml',
	'/sitemap.xml',
	'/llms.txt',
	'/robots.txt',
	'/search-index.json',
	'/api/search.json',
	'/api/probes',
	'/preview',
	'/preview/draft',
	'/404.html',
]

const noindexHeaderPaths = new Set([
	'/search-index.json',
	'/api/search.json',
	'/api/probes',
	'/preview',
	'/preview/draft',
	'/404.html',
])

function resolveLocalSiteAsset(url: string): string | undefined {
	const rawPath = url.startsWith(`${siteOrigin}/`)
		? url.slice(siteOrigin.length)
		: url.startsWith('/') && !url.startsWith('//')
			? url
			: undefined
	if (!rawPath)
		return undefined
	return rawPath.replace(queryOrHashRe, '').replace(leadingSlashesRe, '')
}

function verifyPublicHeadersFile(publicDir: string, errors: string[]): void {
	const headersPath = join(publicDir, '_headers')
	if (!existsSync(headersPath))
		return

	const rules: Array<{ pattern: RegExp, entries: Array<[string, string]> }> = []
	let current: { pattern: RegExp, entries: Array<[string, string]> } | undefined
	for (const raw of readFileSync(headersPath, 'utf8').split(headerLineSplitRe)) {
		const trimmed = raw.trim()
		if (!trimmed || trimmed.startsWith('#'))
			continue
		if (!indentedLineRe.test(raw)) {
			const escaped = trimmed.replace(regexSpecialCharsRe, '\\$&').replace(wildcardStarRe, '.*')
			current = { pattern: new RegExp(`^${escaped}$`), entries: [] }
			rules.push(current)
			continue
		}
		if (current && trimmed.includes(':')) {
			const idx = trimmed.indexOf(':')
			current.entries.push([trimmed.slice(0, idx).trim().toLowerCase(), trimmed.slice(idx + 1).trim()])
		}
	}

	for (const samplePath of sampleHeaderPaths) {
		const merged = new Map<string, string[]>()
		for (const rule of rules) {
			if (!rule.pattern.test(samplePath))
				continue
			for (const [k, v] of rule.entries) {
				const list = merged.get(k) ?? []
				list.push(v)
				merged.set(k, list)
			}
		}
		for (const key of ['cache-control', 'x-robots-tag']) {
			const values = merged.get(key) ?? []
			if (values.length > 1)
				errors.push(`_headers duplicates ${key} on ${samplePath}: ${values.join(', ')}`)
		}
		if (noindexHeaderPaths.has(samplePath)) {
			const robots = (merged.get('x-robots-tag') ?? []).join(', ')
			if (robots !== 'noindex, nofollow')
				errors.push(`_headers missing exact noindex, nofollow on ${samplePath} (got "${robots}")`)
		}
		if (samplePath === '/404.html') {
			const cacheControl = (merged.get('cache-control') ?? []).join(', ')
			if (cacheControl !== 'no-store')
				errors.push(`_headers must set Cache-Control: no-store on /404.html (got "${cacheControl}")`)
		}
	}
}

/** 同时兼容本地（route/index.html）与 CI autoSubfolderIndex=false（route.html）。 */
export function resolveRouteHtmlPath(publicDir: string, route: string): string | undefined {
	const normalized = route.replace(/^\/+|\/+$/g, '')
	if (!normalized) {
		const indexPath = join(publicDir, 'index.html')
		return existsSync(indexPath) ? indexPath : undefined
	}
	const candidates = [
		join(publicDir, normalized, 'index.html'),
		join(publicDir, `${normalized}.html`),
	]
	return candidates.find(path => existsSync(path))
}

export function verifyGeneratedOutput(publicDir: string, options: VerifyOptions = {}): string[] {
	const errors: string[] = []
	const maxEntryRawBytes = options.maxEntryRawBytes ?? 550 * 1024
	const maxEntryBrotliBytes = options.maxEntryBrotliBytes ?? 170 * 1024
	const maxShareImageBytes = options.maxShareImageBytes ?? 150 * 1024
	const maxContentImageBytes = options.maxContentImageBytes ?? 150 * 1024
	const maxIpxImageBytes = options.maxIpxImageBytes ?? 80 * 1024
	const postRoutes = options.postRoutes ?? defaultPostRoutes

	const homePath = resolveRouteHtmlPath(publicDir, '/')
	if (!homePath)
		return [`Missing generated home page in ${publicDir}`]

	const homeHtml = readFileSync(homePath, 'utf8')

	// 1. 响应式背景预加载与体积守卫（R1）
	if (!homeHtml.includes('href="/assets/bg/yuki-1280.webp"') || !homeHtml.includes('href="/assets/bg/yuki-640.webp"'))
		errors.push('Home HTML is missing responsive /assets/bg/yuki-{1280,640}.webp preload links')
	if (homeHtml.includes('Yuki.webp') || homeHtml.includes('kurisu_back.jpg'))
		errors.push('Home HTML still references legacy Yuki.webp or kurisu_back.jpg')

	const bgLimits: Array<[string, number]> = [
		['assets/bg/yuki-1280.webp', 100 * 1024],
		['assets/bg/yuki-640.webp', 40 * 1024],
		['assets/bg/kurisu-640.webp', 25 * 1024],
	]
	for (const [rel, maxBytes] of bgLimits) {
		const full = join(publicDir, rel)
		if (!existsSync(full))
			errors.push(`Missing optimized background asset: ${rel}`)
		else if (statSync(full).size > maxBytes)
			errors.push(`Background asset too large (${statSync(full).size}B > ${maxBytes}B): ${rel}`)
	}
	if (existsSync(join(publicDir, 'assets/kurisu_back.jpg')))
		errors.push('Legacy orphan asset assets/kurisu_back.jpg should be removed')

	// 1.5 封面与正文插图体积预算 + IPX 缩放上限守卫（R12）
	for (const relDir of ['assets/cover', 'assets/blog_image']) {
		const dir = join(publicDir, relDir)
		if (!existsSync(dir))
			continue
		for (const file of readdirSync(dir)) {
			const size = statSync(join(dir, file)).size
			if (size > maxContentImageBytes)
				errors.push(`Content image exceeds budget (${size}B > ${maxContentImageBytes}B): ${relDir}/${file}`)
		}
	}

	const ipxDir = join(publicDir, '_ipx')
	if (existsSync(ipxDir)) {
		const walkIpx = (dir: string) => {
			for (const entry of readdirSync(dir, { withFileTypes: true })) {
				const full = join(dir, entry.name)
				if (entry.isDirectory()) {
					if (entry.name.startsWith('w_2016') || entry.name.startsWith('w_2688'))
						errors.push(`Overscaled 4x IPX variant should not be generated: _ipx/${entry.name}`)
					walkIpx(full)
				}
				else {
					const size = statSync(full).size
					if (size > maxIpxImageBytes)
						errors.push(`Rendered IPX image exceeds budget (${size}B > ${maxIpxImageBytes}B): ${full}`)
				}
			}
		}
		walkIpx(ipxDir)
	}

	// 2. 入口 CSS 守卫：使用新背景、自托管拉丁可变字体、合并为单/极少样式表（R1 + R3 + R8）
	const nuxtDir = join(publicDir, '_nuxt')
	const cssFiles = existsSync(nuxtDir)
		? readdirSync(nuxtDir).filter(name => name.endsWith('.css'))
		: []
	const primaryCssName = cssFiles.find(name => name.startsWith('style.') || name.startsWith('entry.'))
	if (!primaryCssName) {
		errors.push('Missing _nuxt/style.*.css or _nuxt/entry.*.css bundle')
	}
	else {
		const primaryCss = readFileSync(join(nuxtDir, primaryCssName), 'utf8')
		if (primaryCss.includes('Yuki.webp') || primaryCss.includes('kurisu_back.jpg'))
			errors.push(`${primaryCssName} still references legacy Yuki.webp or kurisu_back.jpg`)
		if (!primaryCss.includes('InterVariable-latin.woff2') || !primaryCss.includes('JetBrainsMono-latin.woff2'))
			errors.push(`${primaryCssName} is missing self-hosted InterVariable / JetBrainsMono woff2 @font-face`)
		if (primaryCss.includes('#blog-root>:not(.site-scene,#modals-host)'))
			errors.push(`${primaryCssName} overrides fixed positioning of #blog-panel / .skip-link via #blog-root > :not(...)`)
		if (!primaryCss.includes('@media print'))
			errors.push(`${primaryCssName} is missing @media print stylesheet`)
		if (!primaryCss.includes('prefers-reduced-motion'))
			errors.push(`${primaryCssName} is missing prefers-reduced-motion rules`)
	}
	const homeCssLinkCount = homeHtml.match(nuxtCssLinkRe)?.length ?? 0
	if (homeCssLinkCount > 2)
		errors.push(`Home HTML loads too many split CSS files (${homeCssLinkCount} > 2); keep cssCodeSplit: false`)

	for (const font of ['fonts/InterVariable-latin.woff2', 'fonts/JetBrainsMono-latin.woff2']) {
		if (!existsSync(join(publicDir, font)))
			errors.push(`Missing self-hosted font: ${font}`)
	}

	// 3. 入口 JS 体积预算 + 禁止首页外部字体/KaTeX/Iconify 回退（R3 + R4）
	const entryMatch = entryModuleRe.exec(homeHtml)
	if (!entryMatch?.[1]) {
		errors.push('Could not locate entry module script in index.html')
	}
	else {
		const entryJsPath = join(nuxtDir, entryMatch[1])
		if (!existsSync(entryJsPath)) {
			errors.push(`Entry JS file missing on disk: _nuxt/${entryMatch[1]}`)
		}
		else {
			const buf = readFileSync(entryJsPath)
			const br = brotliCompressSync(buf).length
			if (buf.length > maxEntryRawBytes)
				errors.push(`Entry JS raw size regression: ${buf.length}B > ${maxEntryRawBytes}B`)
			if (br > maxEntryBrotliBytes)
				errors.push(`Entry JS brotli size regression: ${br}B > ${maxEntryBrotliBytes}B`)
		}
	}

	if (forbiddenHomeExtRe.test(homeHtml))
		errors.push('Home HTML references removed third-party font/KaTeX/Iconify host')

	// 4. 分享图与 og:image / twitter:image 守卫（R2）
	if (!homeHtml.includes('property="og:image" content="https://blog.sakimu.com/assets/share/default.jpg"'))
		errors.push('Home HTML og:image must point to /assets/share/default.jpg')
	if (!homeHtml.includes('name="twitter:image"'))
		errors.push('Home HTML is missing twitter:image meta tag')

	const shareDir = join(publicDir, 'assets/share')
	if (!existsSync(shareDir)) {
		errors.push('Missing generated assets/share directory')
	}
	else {
		for (const file of readdirSync(shareDir)) {
			const size = statSync(join(shareDir, file)).size
			if (size > maxShareImageBytes)
				errors.push(`Share image exceeds limit (${size}B > ${maxShareImageBytes}B): ${file}`)
		}
	}

	// 5. Sitemap、robots.txt、404 与 favicon 守卫（R4 + R25）
	const sitemapPath = join(publicDir, 'sitemap.xml')
	if (!existsSync(sitemapPath)) {
		errors.push('Missing generated sitemap.xml')
	}
	else {
		const sitemap = readFileSync(sitemapPath, 'utf8')
		if (sitemap.includes('&amp;amp;'))
			errors.push('sitemap.xml contains double-escaped &amp;amp; entities')
		if (sitemap.includes('<image:loc>'))
			errors.push('sitemap.xml should not auto-discover <image:loc> entries')
		if (!homeLastmodRe.test(sitemap))
			errors.push('sitemap.xml is missing <lastmod> for home page /')
		if (!archiveLastmodRe.test(sitemap))
			errors.push('sitemap.xml is missing <lastmod> for /archive')
		for (const locMatch of sitemap.matchAll(sitemapLocRe)) {
			const loc = locMatch[1]?.trim() ?? ''
			if (!loc.startsWith('https://blog.sakimu.com/')) {
				errors.push(`sitemap.xml contains unexpected origin URL: ${loc}`)
				continue
			}
			const rawRoute = loc.slice('https://blog.sakimu.com'.length)
			let route = rawRoute
			try {
				route = decodeURIComponent(rawRoute)
			}
			catch {
				// 保留原始路径交由存在性校验报错
			}
			if (!resolveRouteHtmlPath(publicDir, route))
				errors.push(`sitemap.xml <loc> does not resolve to generated HTML: ${loc}`)
		}
	}

	const robotsPath = join(publicDir, 'robots.txt')
	if (!existsSync(robotsPath)) {
		errors.push('Missing generated robots.txt')
	}
	else {
		const robots = readFileSync(robotsPath, 'utf8')
		if (!robots.includes('Sitemap: https://blog.sakimu.com/sitemap.xml'))
			errors.push('robots.txt is missing Sitemap: https://blog.sakimu.com/sitemap.xml')
		if (!robots.includes('Disallow: /preview'))
			errors.push('robots.txt is missing Disallow: /preview')
	}

	const notFoundPath = join(publicDir, '404.html')
	if (!existsSync(notFoundPath)) {
		errors.push('Missing generated 404.html')
	}
	else {
		const notFoundHtml = readFileSync(notFoundPath, 'utf8')
		const notFoundRobots = robotsMetaTagRe.exec(notFoundHtml)?.[0]
		const notFoundRobotsVal = notFoundRobots ? contentAttrRe.exec(notFoundRobots)?.[1] : undefined
		if (!notFoundRobotsVal?.includes('noindex'))
			errors.push('404.html is missing noindex robots meta tag')
		if (canonicalLinkTagRe.test(notFoundHtml))
			errors.push('404.html should not emit a canonical link tag')
	}

	verifyPublicHeadersFile(publicDir, errors)

	const iconTag = iconLinkTagRe.exec(homeHtml)?.[0]
	const iconHref = iconTag ? hrefAttrRe.exec(iconTag)?.[1] : undefined
	if (!iconHref) {
		errors.push('Home HTML is missing <link rel="icon" href="...">')
	}
	else if (iconHref.startsWith('/')) {
		const localIcon = join(publicDir, iconHref.replace(leadingSlashesRe, ''))
		if (!existsSync(localIcon))
			errors.push(`Home HTML local favicon missing on disk: ${iconHref}`)
	}

	// 5.5 Atom、JSON Feed 1.1 & OPML 订阅源守卫（R7 + R38）
	const jsonFeedLinkTag = jsonFeedLinkTagRe.exec(homeHtml)?.[0]
	const jsonFeedHref = jsonFeedLinkTag ? hrefAttrRe.exec(jsonFeedLinkTag)?.[1] : undefined
	if (jsonFeedHref !== '/feed.json')
		errors.push('Home HTML is missing <link rel="alternate" type="application/feed+json" href="/feed.json">')

	const atomPath = join(publicDir, 'atom.xml')
	if (!existsSync(atomPath)) {
		errors.push('Missing generated atom.xml')
	}
	else {
		const atom = readFileSync(atomPath, 'utf8')
		if (atom.includes('/assets/cover/'))
			errors.push('atom.xml still embeds raw /assets/cover/ images instead of /assets/share/ JPGs')
		const entries = atom.match(atomEntryRe) ?? []
		if (entries.length === 0)
			errors.push('atom.xml contains no <entry> elements')
		for (const entry of entries) {
			if (!entry.includes('<updated>'))
				errors.push('atom.xml has an <entry> missing required RFC 4287 <updated>')
		}
	}

	const jsonFeedPath = join(publicDir, 'feed.json')
	if (!existsSync(jsonFeedPath)) {
		errors.push('Missing generated feed.json')
	}
	else {
		try {
			const feed = JSON.parse(readFileSync(jsonFeedPath, 'utf8')) as {
				version?: string
				title?: string
				home_page_url?: string
				feed_url?: string
				items?: Array<{
					id?: string
					url?: string
					title?: string
					content_html?: string
					image?: string
					date_modified?: string
				}>
			}
			if (feed.version !== 'https://jsonfeed.org/version/1.1')
				errors.push(`feed.json has unexpected version: ${feed.version ?? 'missing'}`)
			if (!feed.title || feed.home_page_url !== `${siteOrigin}/` || feed.feed_url !== `${siteOrigin}/feed.json`)
				errors.push('feed.json is missing required title/home_page_url/feed_url metadata')
			if (!Array.isArray(feed.items) || feed.items.length === 0) {
				errors.push('feed.json contains no items')
			}
			else {
				for (const item of feed.items) {
					if (!item.id || !item.url || !item.title || !item.content_html || !item.date_modified)
						errors.push(`feed.json item missing required fields: ${item.id ?? 'unknown'}`)
					if (item.id?.includes('00001-example') || item.url?.includes('00001-example'))
						errors.push('feed.json leaked draft/hidden post 00001-example')
					if (item.content_html?.includes('/assets/cover/') || item.image?.includes('/assets/cover/'))
						errors.push(`feed.json embeds raw /assets/cover/ image on ${item.id ?? 'unknown'}`)
				}
			}
		}
		catch {
			errors.push('feed.json is not valid JSON')
		}
	}

	const opmlPath = join(publicDir, 'zhilu.opml')
	if (!existsSync(opmlPath)) {
		errors.push('Missing generated zhilu.opml')
	}
	else {
		const opml = readFileSync(opmlPath, 'utf8')
		if (!opml.includes('GMT</dateModified>') || !opml.includes('GMT</dateCreated>'))
			errors.push('zhilu.opml head dates must use RFC 822 (GMT) format')
	}

	const searchIndexPath = join(publicDir, 'api/search.json')
	if (!existsSync(searchIndexPath)) {
		errors.push('Missing prerendered api/search.json search index')
	}
	else {
		try {
			const sections = JSON.parse(readFileSync(searchIndexPath, 'utf8')) as Array<{ id?: string }>
			if (!Array.isArray(sections) || sections.length === 0)
				errors.push('api/search.json must be a non-empty array of search sections')
			else if (sections.some(s => typeof s.id === 'string' && s.id.includes('00001-example')))
				errors.push('api/search.json leaked draft/hidden post 00001-example')
		}
		catch {
			errors.push('api/search.json is not valid JSON')
		}
	}

	const commandIndexPath = join(publicDir, 'search-index.json')
	if (!existsSync(commandIndexPath)) {
		errors.push('Missing prerendered search-index.json command search index')
	}
	else {
		try {
			const entries = JSON.parse(readFileSync(commandIndexPath, 'utf8')) as Array<{
				path?: string
				title?: string
				description?: string
				categories?: unknown
				tags?: unknown
				published?: string
			}>
			if (!Array.isArray(entries) || entries.length === 0) {
				errors.push('search-index.json must be a non-empty array of public posts')
			}
			else {
				for (const item of entries) {
					if (
						typeof item.path !== 'string'
						|| !item.path.startsWith('/')
						|| typeof item.title !== 'string'
						|| !item.title
						|| typeof item.description !== 'string'
						|| !Array.isArray(item.categories)
						|| !Array.isArray(item.tags)
						|| typeof item.published !== 'string'
					) {
						errors.push(`search-index.json item missing required fields: ${item.path ?? 'unknown'}`)
					}
					if (typeof item.path === 'string' && (item.path.includes('00001-example') || item.path.includes('00002-featured-article-demo')))
						errors.push(`search-index.json leaked draft/hidden post: ${item.path}`)
				}
			}
		}
		catch {
			errors.push('search-index.json is not valid JSON')
		}
	}

	// 6. 页面级 SSR TOC（R4）与无障碍不变量（R5）
	const allRoutes = [...defaultPageRoutes, ...postRoutes]
	for (const route of allRoutes) {
		const htmlPath = resolveRouteHtmlPath(publicDir, route)
		if (!htmlPath) {
			errors.push(`Missing generated HTML for route: ${route}`)
			continue
		}
		const html = readFileSync(htmlPath, 'utf8')

		if (!html.includes('class="skip-link') || !html.includes('href="#main-content"'))
			errors.push(`Route ${route} is missing skip-to-content link`)

		const h1Count = html.match(h1OpenRe)?.length ?? 0
		if (h1Count !== 1)
			errors.push(`Route ${route} should have exactly 1 <h1>, found ${h1Count}`)

		if (html.includes('<div class="search-btn'))
			errors.push(`Route ${route} renders search trigger as <div> instead of <button>`)

		if (html.includes('class="blog-header" suffix='))
			errors.push(`Route ${route} leaks unsupported suffix attribute onto .blog-header`)

		for (const imgMatch of html.matchAll(imgTagRe)) {
			if (!imgAltAttrRe.test(imgMatch[0]))
				errors.push(`Route ${route} has <img> without alt attribute: ${imgMatch[0].slice(0, 80)}`)
			if (imgMatch[0].includes('link-card-icon') && imgMatch[0].includes('width="1344"'))
				errors.push(`Route ${route} emits oversized width="1344" on .link-card-icon`)
		}

		for (const aMatch of html.matchAll(targetBlankAnchorRe)) {
			if (!aMatch[0].includes('noopener') || !aMatch[0].includes('noreferrer'))
				errors.push(`Route ${route} has target="_blank" link missing noopener/noreferrer: ${aMatch[0].slice(0, 100)}`)
		}

		for (const btnMatch of html.matchAll(buttonOpenTagRe)) {
			if (!buttonTypeAttrRe.test(btnMatch[0]))
				errors.push(`Route ${route} has <button> without explicit type attribute: ${btnMatch[0].slice(0, 100)}`)
		}

		const expectedUrl = `${siteOrigin}${route}`
		const canonicalTag = canonicalLinkTagRe.exec(html)?.[0]
		const canonicalHref = canonicalTag ? hrefAttrRe.exec(canonicalTag)?.[1] : undefined
		if (canonicalHref !== expectedUrl)
			errors.push(`Route ${route} canonical "${canonicalHref ?? 'missing'}" !== "${expectedUrl}"`)

		const ogUrlTag = ogUrlMetaTagRe.exec(html)?.[0]
		const ogUrlContent = ogUrlTag ? contentAttrRe.exec(ogUrlTag)?.[1] : undefined
		if (ogUrlContent !== expectedUrl)
			errors.push(`Route ${route} og:url "${ogUrlContent ?? 'missing'}" !== "${expectedUrl}"`)

		const ogImgTag = ogImageMetaTagRe.exec(html)?.[0]
		const ogImgUrl = ogImgTag ? contentAttrRe.exec(ogImgTag)?.[1] : undefined
		const twImgTag = twitterImageMetaTagRe.exec(html)?.[0]
		const twImgUrl = twImgTag ? contentAttrRe.exec(twImgTag)?.[1] : undefined
		if (!ogImgUrl || !twImgUrl) {
			errors.push(`Route ${route} is missing og:image or twitter:image`)
		}
		else {
			for (const [label, imgUrl] of [['og:image', ogImgUrl], ['twitter:image', twImgUrl]] as const) {
				const relAsset = resolveLocalSiteAsset(imgUrl)
				if (relAsset && !existsSync(join(publicDir, relAsset)))
					errors.push(`Route ${route} ${label} asset missing on disk: /${relAsset}`)
			}
		}

		if (postRoutes.includes(route)) {
			const asideMatch = asideTocRe.exec(html)
			if (!asideMatch?.[1] || asideMatch[1].includes('no-toc') || !asideMatch[1].includes('<ol'))
				errors.push(`Post route ${route} failed SSR TOC prerender (missing <ol> or fell back to no-toc)`)
			if (!html.includes('https://blog.sakimu.com/assets/share/'))
				errors.push(`Post route ${route} is missing /assets/share/ image in SEO/JSON-LD`)
			if (!html.includes('property="article:published_time"') || !html.includes('"BlogPosting"'))
				errors.push(`Post route ${route} is missing article:published_time or BlogPosting JSON-LD`)
		}
	}

	return errors
}
