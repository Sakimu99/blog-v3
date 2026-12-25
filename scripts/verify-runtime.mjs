/**
 * 本地离线运行时验证脚本（零外部网络依赖）：
 * 在 127.0.0.1 随机端口托管 .output/public，使用 playwright-core 验证桌面/移动端零横向溢出、
 * CLS <= 0.05、零控制台/水合错误、搜索按需加载与错误重试、灯箱/抽屉/Tab 键盘无障碍、
 * 减少动态效果与打印样式，以及完整 SPA 导航不加载 sqlite3.wasm。
 */
import { Buffer } from 'node:buffer'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import process from 'node:process'

const publicDir = resolve(process.argv[2] || '.output/public')
const routes = [
	'/',
	'/archive',
	'/tags',
	'/link',
	'/tools',
	'/servers',
	'/2026/10003-terminal_better_macos',
	'/2026/10004-weixin-hermes-bot',
	'/2026/10005-blog-giscus-comment',
]

const mimeTypes = {
	'.avif': 'image/avif',
	'.css': 'text/css; charset=utf-8',
	'.gif': 'image/gif',
	'.html': 'text/html; charset=utf-8',
	'.ico': 'image/x-icon',
	'.jpeg': 'image/jpeg',
	'.jpg': 'image/jpeg',
	'.js': 'application/javascript; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.mjs': 'application/javascript; charset=utf-8',
	'.opml': 'text/x-opml; charset=utf-8',
	'.png': 'image/png',
	'.svg': 'image/svg+xml',
	'.txt': 'text/plain; charset=utf-8',
	'.wasm': 'application/wasm',
	'.webp': 'image/webp',
	'.woff2': 'font/woff2',
	'.xml': 'application/xml; charset=utf-8',
}

const trailingSlashPattern = /\/+$/
const leadingSlashPattern = /^\/+/
const chromiumDirPattern = /^chromium-(\d+)$/
const headlessShellDirPattern = /^chromium_headless_shell-(\d+)$/
const headerLineSplitPattern = /\r?\n/
const indentedLinePattern = /^\s/
const svgYCoordPattern = /[ML][\d.]+ (-?[\d.]+)/g
const matrixScaleXPattern = /^matrix\(([^,]+),/
const transparentGif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

function parsePublicHeaders() {
	const headersFile = join(publicDir, '_headers')
	if (!existsSync(headersFile))
		return []
	const rules = []
	let current = null
	for (const raw of readFileSync(headersFile, 'utf8').split(headerLineSplitPattern)) {
		const trimmed = raw.trim()
		if (!trimmed || trimmed.startsWith('#'))
			continue
		if (!indentedLinePattern.test(raw)) {
			current = { pattern: trimmed, entries: [] }
			rules.push(current)
			continue
		}
		if (current && trimmed.includes(':')) {
			const idx = trimmed.indexOf(':')
			const key = trimmed.slice(0, idx).trim()
			const value = trimmed.slice(idx + 1).trim()
			if (key.toLowerCase() !== 'strict-transport-security')
				current.entries.push([key, value])
		}
	}
	return rules
}

function matchHeaderRule(pattern, pathname) {
	if (pattern === '/*')
		return true
	if (pattern.endsWith('/*'))
		return pathname.startsWith(pattern.slice(0, -1))
	return pathname === pattern
}

function buildHeadersForPath(rules, pathname, baseHeaders) {
	const out = { ...baseHeaders }
	const lowerKeys = new Map(Object.keys(out).map(k => [k.toLowerCase(), k]))
	for (const rule of rules) {
		if (!matchHeaderRule(rule.pattern, pathname))
			continue
		for (const [key, value] of rule.entries) {
			const lower = key.toLowerCase()
			if (lower === 'content-type') {
				const existing = lowerKeys.get(lower)
				if (existing)
					delete out[existing]
				out[key] = value
				lowerKeys.set(lower, key)
				continue
			}
			const existing = lowerKeys.get(lower)
			if (existing) {
				out[existing] = `${out[existing]}, ${value}`
			}
			else {
				out[key] = value
				lowerKeys.set(lower, key)
			}
		}
	}
	return out
}

function findChromiumExecutable(chromium) {
	if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH && existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH))
		return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH

	const defaultPath = chromium.executablePath()
	if (defaultPath && existsSync(defaultPath))
		return defaultPath

	const cacheRoot = process.platform === 'win32'
		? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'ms-playwright')
		: process.platform === 'darwin'
			? join(homedir(), 'Library', 'Caches', 'ms-playwright')
			: join(homedir(), '.cache', 'ms-playwright')

	if (existsSync(cacheRoot)) {
		const entries = readdirSync(cacheRoot, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)
		const fullBrowsers = entries
			.map(name => ({ name, rev: Number(chromiumDirPattern.exec(name)?.[1] ?? -1) }))
			.filter(item => item.rev >= 0)
			.sort((a, b) => b.rev - a.rev)

		for (const item of fullBrowsers) {
			const relCandidates = process.platform === 'win32'
				? ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']
				: process.platform === 'darwin'
					? ['chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']
					: ['chrome-linux/chrome']
			for (const rel of relCandidates) {
				const full = join(cacheRoot, item.name, rel)
				if (existsSync(full))
					return full
			}
		}

		const shells = entries
			.map(name => ({ name, rev: Number(headlessShellDirPattern.exec(name)?.[1] ?? -1) }))
			.filter(item => item.rev >= 0)
			.sort((a, b) => b.rev - a.rev)

		for (const item of shells) {
			const rel = process.platform === 'win32'
				? 'chrome-headless-shell-win64/chrome-headless-shell.exe'
				: 'chrome-linux/headless_shell'
			const full = join(cacheRoot, item.name, rel)
			if (existsSync(full))
				return full
		}
	}

	return undefined
}

function resolveStaticFile(pathname) {
	let decoded
	try {
		decoded = decodeURIComponent(pathname)
	}
	catch {
		return null
	}
	if (decoded.includes('\0'))
		return null
	const clean = decoded.replace(leadingSlashPattern, '').replace(trailingSlashPattern, '')
	const candidates = clean
		? [join(publicDir, clean), join(publicDir, clean, 'index.html'), join(publicDir, `${clean}.html`)]
		: [join(publicDir, 'index.html')]

	for (const candidate of candidates) {
		const full = resolve(candidate)
		if (!full.startsWith(publicDir))
			continue
		if (existsSync(full) && statSync(full).isFile())
			return full
	}
	return null
}

function createMockProbesPayload() {
	const now = Date.now()
	return {
		generatedAt: now,
		historyHours: 24,
		servers: [
			{
				id: 'us-a',
				name: 'Advin 密苏里州',
				region: '美国',
				online: true,
				latencyMs: 38.4,
				lastNetworkCheck: now - 5_000,
				lastHeartbeat: now - 8_000,
				metrics: {
					cpuPercent: 24.5,
					memoryPercent: 52.0,
					memoryUsedBytes: 2_147_483_648,
					memoryTotalBytes: 4_294_967_296,
					diskPercent: 31.2,
					diskUsedBytes: 15_000_000_000,
					diskTotalBytes: 48_000_000_000,
					load1: 0.48,
					uptimeSeconds: 172_800,
				},
				history: {
					metrics: [
						{ at: now - 3_600_000, cpuPercent: 18, memoryPercent: 49, diskPercent: 31 },
						{ at: now - 1_800_000, cpuPercent: 22, memoryPercent: 51, diskPercent: 31.1 },
						{ at: now - 8_000, cpuPercent: 24.5, memoryPercent: 52, diskPercent: 31.2 },
					],
					network: [
						{ at: now - 3_600_000, reachable: true, latencyMs: 36.1 },
						{ at: now - 5_000, reachable: true, latencyMs: 38.4 },
					],
				},
			},
		],
	}
}

async function attachOfflineRoutes(context, origin, options = {}) {
	await context.route('**/*', async (route) => {
		const req = route.request()
		const url = req.url()
		if (url.startsWith(`${origin}/api/probes`)) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json; charset=utf-8',
				body: JSON.stringify(createMockProbesPayload()),
			})
			return
		}
		if (options.failSearch && url.startsWith(`${origin}/api/search.json`)) {
			await route.abort()
			return
		}
		if (url.startsWith(origin)) {
			await route.continue()
			return
		}
		if (req.resourceType() === 'image') {
			await route.fulfill({ status: 200, contentType: 'image/gif', body: transparentGif })
			return
		}
		if (req.resourceType() === 'script') {
			const body = url.includes('esm.sh/shiki/langs') ? 'export const bundledLanguages = {};' : ''
			await route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body })
			return
		}
		if (req.resourceType() === 'stylesheet') {
			await route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: '' })
			return
		}
		await route.fulfill({ status: 204, body: '' })
	})
}

async function startStaticServer() {
	const headerRules = parsePublicHeaders()
	const server = createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1')
		const filePath = resolveStaticFile(url.pathname)
		if (!filePath) {
			const fallback404 = join(publicDir, '404.html')
			if (existsSync(fallback404)) {
				res.writeHead(404, buildHeadersForPath(headerRules, '/404.html', { 'Content-Type': 'text/html; charset=utf-8' }))
				res.end(readFileSync(fallback404))
				return
			}
			res.writeHead(404, buildHeadersForPath(headerRules, '/404.html', { 'Content-Type': 'text/plain; charset=utf-8' }))
			res.end('Not Found')
			return
		}
		const contentType = mimeTypes[extname(filePath).toLowerCase()] || 'application/octet-stream'
		res.writeHead(200, buildHeadersForPath(headerRules, url.pathname, { 'Content-Type': contentType }))
		res.end(readFileSync(filePath))
	})

	await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
	const address = server.address()
	return { server, origin: `http://127.0.0.1:${address.port}` }
}

async function main() {
	if (!existsSync(join(publicDir, 'index.html'))) {
		console.error(`verify:runtime failed: missing ${join(publicDir, 'index.html')} (run pnpm generate first)`)
		process.exit(1)
	}

	const { chromium } = await import('playwright-core')
	const executablePath = findChromiumExecutable(chromium)
	if (!executablePath) {
		console.error('verify:runtime failed: Chromium binary not found (set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH or install Playwright Chromium)')
		process.exit(1)
	}

	const { server, origin } = await startStaticServer()
	const browser = await chromium.launch({ executablePath })
	const failures = []

	try {
		// 1. Desktop & mobile CWV (CLS <= 0.05), zero overflow, zero console/page/hydration errors
		for (const [vpName, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
			const context = await browser.newContext({ viewport })
			await attachOfflineRoutes(context, origin)
			const page = await context.newPage()
			await page.addInitScript(() => {
				globalThis.__cls = 0
				new PerformanceObserver((list) => {
					for (const entry of list.getEntries()) {
						if (!entry.hadRecentInput)
							globalThis.__cls += entry.value
					}
				}).observe({ type: 'layout-shift', buffered: true })
			})

			for (const routePath of routes) {
				const consoleErrors = []
				const pageErrors = []
				let eagerSearchHits = 0
				const onConsole = (msg) => {
					if (msg.type() === 'error' || msg.text().toLowerCase().includes('hydration'))
						consoleErrors.push(`${msg.type()}: ${msg.text()}`)
				}
				const onPageError = err => pageErrors.push(String(err))
				const onRequest = (req) => {
					const u = req.url().toLowerCase()
					if (u.includes('sqlite') || u.includes('sql_dump') || u.includes('/api/search.json') || u.includes('/search-index.json'))
						eagerSearchHits++
				}
				page.on('console', onConsole)
				page.on('pageerror', onPageError)
				page.on('request', onRequest)

				await page.goto(`${origin}${routePath}`, { waitUntil: 'networkidle' })
				await page.waitForTimeout(150)

				const stats = await page.evaluate(() => {
					const unlabeledControls = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea, select')).filter((el) => {
						if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'))
							return false
						if (el.closest('label')?.textContent?.trim())
							return false
						const id = el.getAttribute('id')
						return !(id && document.querySelector(`label[for="${CSS.escape(id)}"]`))
					}).length
					const untypedButtons = Array.from(document.querySelectorAll('button')).filter(b => !b.getAttribute('type')).length
					return {
						ovfX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
						cls: Number((globalThis.__cls || 0).toFixed(4)),
						unlabeledControls,
						untypedButtons,
					}
				})

				if (stats.ovfX > 0)
					failures.push(`${vpName} ${routePath}: horizontal overflow ${stats.ovfX}px`)
				if (stats.cls > 0.05)
					failures.push(`${vpName} ${routePath}: CLS ${stats.cls} > 0.05`)
				if (stats.unlabeledControls > 0)
					failures.push(`${vpName} ${routePath}: unlabeled form controls (${stats.unlabeledControls})`)
				if (stats.untypedButtons > 0)
					failures.push(`${vpName} ${routePath}: untyped <button> elements (${stats.untypedButtons})`)
				if (eagerSearchHits > 0)
					failures.push(`${vpName} ${routePath}: eager search/sqlite fetch (${eagerSearchHits})`)
				if (consoleErrors.length)
					failures.push(`${vpName} ${routePath}: console errors ${consoleErrors.join('; ')}`)
				if (pageErrors.length)
					failures.push(`${vpName} ${routePath}: page errors ${pageErrors.join('; ')}`)

				page.off('console', onConsole)
				page.off('pageerror', onPageError)
				page.off('request', onRequest)
			}
			await context.close()
		}

		// 2. Mobile root fixed layout + drawer focus management & Escape restoration
		{
			const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
			await attachOfflineRoutes(context, origin)
			const page = await context.newPage()
			await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
			const layout = await page.evaluate(() => {
				const skip = document.querySelector('.skip-link')
				const panel = document.querySelector('#blog-panel')
				const shell = document.querySelector('#layout-shell')
				return {
					skipPos: getComputedStyle(skip).position,
					skipBottom: Math.round(skip.getBoundingClientRect().bottom),
					panelPos: getComputedStyle(panel).position,
					panelZ: getComputedStyle(panel).zIndex,
					panelBottom: Math.round(panel.getBoundingClientRect().bottom),
					shellTop: Math.round(shell.getBoundingClientRect().top),
				}
			})
			if (layout.skipPos !== 'fixed' || layout.skipBottom > 0)
				failures.push(`Mobile .skip-link broken: ${JSON.stringify(layout)}`)
			if (layout.panelPos !== 'fixed' || layout.panelZ !== '100' || layout.panelBottom > 844)
				failures.push(`Mobile #blog-panel broken: ${JSON.stringify(layout)}`)
			if (layout.shellTop !== 0)
				failures.push(`Mobile #layout-shell top shifted: ${layout.shellTop}`)

			const toggleBtn = page.locator('#blog-panel button.toggle-sidebar')
			await toggleBtn.focus()
			await toggleBtn.click()
			await page.waitForTimeout(150)
			const drawerState = await page.evaluate(() => ({
				open: document.querySelector('#blog-sidebar')?.classList.contains('show'),
				focusInside: document.querySelector('#blog-sidebar')?.contains(document.activeElement),
				expanded: document.querySelector('#blog-panel button.toggle-sidebar')?.getAttribute('aria-expanded'),
			}))
			if (!drawerState.open || !drawerState.focusInside || drawerState.expanded !== 'true')
				failures.push(`Mobile drawer open/focus failed: ${JSON.stringify(drawerState)}`)

			await page.keyboard.press('Escape')
			await page.waitForTimeout(150)
			const afterEsc = await page.evaluate(() => ({
				open: document.querySelector('#blog-sidebar')?.classList.contains('show'),
				restored: document.activeElement?.classList.contains('toggle-sidebar'),
			}))
			if (afterEsc.open || !afterEsc.restored)
				failures.push(`Mobile drawer Escape/focus restore failed: ${JSON.stringify(afterEsc)}`)
			await context.close()
		}

		// 3. Search on-demand /api/search.json + cached reopen + offline failure/retry (0 sqlite WASM)
		{
			const searchState = { failSearch: true }
			const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
			await attachOfflineRoutes(context, origin, searchState)
			const page = await context.newPage()
			let wasmHits = 0
			let searchSuccessHits = 0
			page.on('request', (req) => {
				if (req.url().toLowerCase().includes('sqlite') || req.url().includes('sql_dump'))
					wasmHits++
			})
			page.on('response', (res) => {
				if (res.url().startsWith(`${origin}/api/search.json`) && res.status() === 200)
					searchSuccessHits++
			})
			await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
			await page.click('button.search-btn')
			await page.waitForSelector('[role="dialog"] [role="alert"]', { timeout: 5000 })
			searchState.failSearch = false
			await page.click('[role="dialog"] button.retry-btn')
			const maxLenAttr = await page.locator('[role="dialog"] input.search-input').getAttribute('maxlength')
			if (maxLenAttr !== '120')
				failures.push(`Search input maxlength expected 120, got ${maxLenAttr}`)
			await page.fill('[role="dialog"] input.search-input', 'Giscus')
			await page.waitForSelector('#search-results-list [role="option"]', { timeout: 5000 })
			const retryCount = await page.locator('#search-results-list [role="option"]').count()
			const searchLiveCount = (await page.locator('[role="dialog"] .sr-only[role="status"][aria-live="polite"]').textContent())?.trim() || ''
			if (retryCount < 1 || !searchLiveCount.includes('找到'))
				failures.push(`Search retry recovery or live count failed: count=${retryCount}, status="${searchLiveCount}"`)

			await page.keyboard.press('Escape')
			await page.waitForTimeout(250)
			await page.click('button.search-btn')
			await page.fill('[role="dialog"] input.search-input', 'Hermes')
			await page.waitForSelector('#search-results-list [role="option"]', { timeout: 5000 })

			// Unmatched empty state & Escape close
			await page.fill('[role="dialog"] input.search-input', 'zzzznomatch999')
			await page.locator('[role="dialog"] .no-result[role="status"]', { hasText: '无结果' }).waitFor({ timeout: 5000 })
			await page.keyboard.press('Escape')
			await page.waitForTimeout(200)
			if (await page.locator('[role="dialog"][aria-label="站内搜索"]').count() !== 0)
				failures.push('Search dialog did not close on Escape')

			if (searchSuccessHits !== 1)
				failures.push(`Search reopen redundantly refetched /api/search.json (${searchSuccessHits} hits)`)
			if (wasmHits > 0)
				failures.push(`Search unexpectedly fetched sqlite/sql_dump (${wasmHits})`)
			await context.close()
		}

		// 3.5 Path-specific _headers parity (/search-index.json, /api/search.json, /preview, /404.html — exact single noindex & cache headers) + malformed %zz safety
		for (const noIndexPath of ['/search-index.json', '/api/search.json', '/preview', '/404.html']) {
			const res = await fetch(`${origin}${noIndexPath}`)
			const robots = res.headers.get('x-robots-tag')
			if (robots !== 'noindex, nofollow')
				failures.push(`_headers parity failed on ${noIndexPath}: X-Robots-Tag=${robots}`)
			if (noIndexPath === '/404.html' && res.headers.get('cache-control') !== 'no-store')
				failures.push(`_headers parity failed on /404.html: Cache-Control=${res.headers.get('cache-control')}`)
			if ((noIndexPath === '/api/search.json' || noIndexPath === '/search-index.json') && res.headers.get('cache-control') !== 'public, max-age=3600, stale-while-revalidate=86400')
				failures.push(`_headers parity failed on ${noIndexPath}: Cache-Control=${res.headers.get('cache-control')}`)
		}
		const malformedRes = await fetch(`${origin}/%zz`)
		if (malformedRes.status !== 404)
			failures.push(`Malformed URI /%zz expected 404 from static server, got ${malformedRes.status}`)

		// 3.6 JSON Feed 1.1 (/feed.json) live Content-Type, cache header & schema contract
		{
			const feedRes = await fetch(`${origin}/feed.json`)
			const feedType = feedRes.headers.get('content-type') || ''
			const feedCache = feedRes.headers.get('cache-control') || ''
			if (feedRes.status !== 200 || !feedType.includes('application/feed+json') || feedCache !== 'public, max-age=3600, stale-while-revalidate=86400') {
				failures.push(`/feed.json headers invalid: status=${feedRes.status} content-type=${feedType} cache-control=${feedCache}`)
			}
			else {
				const feedDoc = await feedRes.json()
				const validItems = Array.isArray(feedDoc.items)
					&& feedDoc.items.length > 0
					&& feedDoc.items.every(item => item.id && item.url && item.title && item.content_html && item.date_modified)
				if (feedDoc.version !== 'https://jsonfeed.org/version/1.1' || feedDoc.feed_url !== 'https://blog.sakimu.com/feed.json' || !validItems)
					failures.push(`/feed.json schema invalid: version=${feedDoc.version} items=${feedDoc.items?.length}`)
			}
		}

		// 3.7 Command Palette (Ctrl+K) on-demand /search-index.json, safe <mark> highlight, Enter SPA nav (0 sqlite WASM), cached reopen, Esc close & editable-target guard
		{
			const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
			await attachOfflineRoutes(context, origin)
			const page = await context.newPage()
			let cmdIndexHits = 0
			let cmdWasmHits = 0
			page.on('request', (req) => {
				const u = req.url().toLowerCase()
				if (u.includes('sqlite') || u.includes('sql_dump'))
					cmdWasmHits++
			})
			page.on('response', (res) => {
				if (res.url().startsWith(`${origin}/search-index.json`) && res.status() === 200)
					cmdIndexHits++
			})

			await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
			if (cmdIndexHits !== 0)
				failures.push(`CommandPalette eagerly fetched /search-index.json on initial load (${cmdIndexHits})`)

			await page.keyboard.press('Control+k')
			await page.waitForSelector('[role="dialog"][aria-modal="true"][aria-label="快捷命令面板"]', { timeout: 5000 })
			await page.waitForSelector('#command-palette-list [role="option"]', { timeout: 5000 })
			await page.fill('#command-palette-input', 'Giscus')
			await page.waitForFunction(() => document.querySelectorAll('#command-palette-list [role="option"]').length === 1, undefined, { timeout: 5000 })
			const markCount = await page.locator('#command-palette-list mark.command-palette-mark').count()
			const cmdStatus = (await page.locator('.command-palette-status[role="status"][aria-live="polite"]').textContent())?.trim() || ''
			if (markCount < 1 || !cmdStatus.includes('找到 1'))
				failures.push(`CommandPalette highlight/status failed: marks=${markCount} status="${cmdStatus}"`)

			await page.keyboard.press('Enter')
			await page.waitForURL(`${origin}/2026/10005-blog-giscus-comment`, { timeout: 8000 })

			// Reopen with Ctrl+K (cached, must not refetch) and close with Escape
			await page.keyboard.press('Control+k')
			await page.waitForSelector('[role="dialog"][aria-modal="true"][aria-label="快捷命令面板"]', { timeout: 5000 })
			await page.keyboard.press('Escape')
			await page.locator('[role="dialog"][aria-label="快捷命令面板"]').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
			const cmdOpenAfterEsc = await page.locator('[role="dialog"][aria-label="快捷命令面板"]').count()
			if (cmdOpenAfterEsc !== 0)
				failures.push('CommandPalette did not close on Escape')

			// Editable input guard: Ctrl+K inside #archive-search must not hijack typing
			await page.goto(`${origin}/archive`, { waitUntil: 'networkidle' })
			await page.locator('#archive-search').focus()
			await page.keyboard.press('Control+k')
			await page.waitForTimeout(150)
			if (await page.locator('[role="dialog"][aria-label="快捷命令面板"]').count() !== 0)
				failures.push('CommandPalette hijacked Ctrl+K while focused in #archive-search input')

			if (cmdIndexHits !== 1)
				failures.push(`CommandPalette expected exactly 1 cached /search-index.json fetch, got ${cmdIndexHits}`)
			if (cmdWasmHits > 0)
				failures.push(`CommandPalette unexpectedly fetched sqlite/sql_dump (${cmdWasmHits})`)
			await context.close()
		}

		// 4. Lightbox, ProsePre collapse/copy, Tabs, /servers a11y, /404 recovery, reduced-motion, @media print & full SPA nav
		{
			const context = await browser.newContext({
				viewport: { width: 1440, height: 900 },
				reducedMotion: 'reduce',
				permissions: ['clipboard-read', 'clipboard-write'],
			})
			await attachOfflineRoutes(context, origin)
			const page = await context.newPage()

			// Reduced motion check
			await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
			const transitionDur = await page.evaluate(() =>
				Number.parseFloat(getComputedStyle(document.querySelector('.article-card') || document.body).transitionDuration),
			)
			if (transitionDur > 0.001)
				failures.push(`prefers-reduced-motion transitionDuration not clamped: ${transitionDur}s`)

			// Lightbox & ProsePre keyboard a11y
			await page.goto(`${origin}/2026/10003-terminal_better_macos`, { waitUntil: 'networkidle' })
			const coverTab = await page.locator('.post-cover img').first().getAttribute('tabindex')
			if (coverTab !== null)
				failures.push(`PostHeader .post-cover should not be tabbable (tabindex=${coverTab})`)

			const bodyImg = page.locator('article figure.image img[role="button"][tabindex="0"]').first()
			await bodyImg.focus()
			await page.keyboard.press('Enter')
			await page.waitForSelector('[role="dialog"][aria-modal="true"][aria-label="图片预览"]', { timeout: 5000 })
			await page.waitForTimeout(100)
			const lbFocus = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
			await page.keyboard.press('Tab')
			const lbTrap = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
			await page.keyboard.press('Escape')
			await page.waitForTimeout(150)
			const lbRestored = await page.evaluate(() => document.activeElement?.tagName)
			if (lbFocus !== '关闭灯箱' || lbTrap !== '关闭灯箱' || lbRestored !== 'IMG')
				failures.push(`Lightbox keyboard a11y failed: focus=${lbFocus}, trap=${lbTrap}, restored=${lbRestored}`)

			// /link WAI-ARIA Tabs + relative myFeed
			await page.goto(`${origin}/link`, { waitUntil: 'networkidle' })
			await page.locator('[role="tablist"] [role="tab"]').nth(0).focus()
			await page.keyboard.press('ArrowRight')
			const tab2Selected = await page.locator('[role="tablist"] [role="tab"]').nth(1).getAttribute('aria-selected')
			const myFeedHref = await page.locator('.link-tab a.feed-card').getAttribute('href')
			if (tab2Selected !== 'true' || myFeedHref !== '/')
				failures.push(`/link Tabs or myFeed check failed: tab2=${tab2Selected}, href=${myFeedHref}`)

			// /servers progressbar, SVG summary a11y, and latency path Y-bounds inside [0, 54]
			await page.goto(`${origin}/servers`, { waitUntil: 'networkidle' })
			await page.locator('.node-card', { hasText: 'Advin 密苏里州' }).first().locator('.node-details summary').click()
			await page.waitForTimeout(150)
			const serversA11y = await page.evaluate(() => {
				const bars = Array.from(document.querySelectorAll('[role="progressbar"]'))
				const hasVal = bars.some(b => b.getAttribute('aria-valuenow') === '25')
				const cards = Array.from(document.querySelectorAll('.node-card'))
				const usACard = cards.find(c => c.textContent?.includes('Advin 密苏里州'))
				const svgLabel = usACard?.querySelector('.trend-chart svg[role="img"]')?.getAttribute('aria-label') || ''
				const latencyD = usACard?.querySelector('.network-chart path.latency-line')?.getAttribute('d') || ''
				return { barCount: bars.length, hasVal, svgLabel, latencyD }
			})
			const latencyYs = Array.from(serversA11y.latencyD.matchAll(svgYCoordPattern), m => Number(m[1]))
			const badLatencyY = latencyYs.some(y => y < 0 || y > 54)
			if (serversA11y.barCount < 3 || !serversA11y.hasVal || !serversA11y.svgLabel.includes('个样本') || latencyYs.length < 2 || badLatencyY)
				failures.push(`/servers a11y/SVG check failed: ${JSON.stringify(serversA11y)}`)

			// /servers @media print check (refresh button & orbit ring hidden, reading-card white)
			await page.emulateMedia({ media: 'print' })
			const serversPrint = await page.evaluate(() => {
				const refreshDisplay = getComputedStyle(document.querySelector('.refresh-button')).display
				const ringDisplay = getComputedStyle(document.querySelector('.status-orbit-ring')).display
				const cardBg = getComputedStyle(document.querySelector('.status-hero.reading-card')).backgroundColor
				return {
					ok: refreshDisplay === 'none' && ringDisplay === 'none' && cardBg === 'rgb(255, 255, 255)',
					refreshDisplay,
					ringDisplay,
					cardBg,
				}
			})
			await page.emulateMedia({ media: 'screen' })
			if (!serversPrint.ok)
				failures.push(`/servers @media print check failed: ${JSON.stringify(serversPrint)}`)

			// Article TOC jump + IntersectionObserver ScrollSpy aria-current="location" E2E
			await page.goto(`${origin}/2026/10004-weixin-hermes-bot`, { waitUntil: 'networkidle' })
			const tocLink = page.locator('#blog-aside nav.toc-nav[aria-label="文章目录"] ol a[href^="#"]').first()
			const tocHref = await tocLink.getAttribute('href')
			await tocLink.click()
			await page.waitForTimeout(180)
			const tocJumpOk = await page.evaluate((href) => {
				const id = href?.slice(1) || ''
				return Boolean(id && document.getElementById(id) && decodeURIComponent(location.hash) === `#${id}`)
			}, tocHref)
			await page.evaluate(() => window.scrollTo(0, Math.round(document.documentElement.scrollHeight * 0.45)))
			await page.waitForTimeout(180)
			const tocActiveCount = await page.locator('#blog-aside nav.toc-nav a[aria-current="location"]').count()
			if (!tocHref || !tocJumpOk || tocActiveCount !== 1)
				failures.push(`Article TOC jump/ScrollSpy failed: href=${tocHref} jumpOk=${tocJumpOk} activeCount=${tocActiveCount}`)

			// Zero-WASM /archive instant filter (category/tag pills, keyword search, URL sync, empty reset, print hide)
			await page.goto(`${origin}/archive`, { waitUntil: 'networkidle' })
			const initialArchiveItems = await page.locator('.archive-list .article-item').count()
			await page.fill('#archive-search', 'Giscus')
			await page.waitForFunction(() => document.querySelectorAll('.archive-list .article-item').length === 1 && new URL(window.location.href).searchParams.get('q') === 'Giscus', undefined, { timeout: 5000 })
			const giscusItems = await page.locator('.archive-list .article-item').count()
			const archiveQuery = new URL(page.url()).searchParams.get('q')
			const archiveStatus = (await page.locator('.archive-filter-status[role="status"][aria-live="polite"]').textContent())?.trim() || ''
			if (initialArchiveItems < 3 || giscusItems !== 1 || archiveQuery !== 'Giscus' || !archiveStatus.includes('筛选命中 1'))
				failures.push(`/archive search filter failed: initial=${initialArchiveItems} matched=${giscusItems} q=${archiveQuery} status="${archiveStatus}"`)
			await page.fill('#archive-search', 'zzzznomatch999')
			await page.locator('.archive-empty').waitFor({ state: 'visible', timeout: 5000 })
			const emptyVisible = await page.locator('.archive-empty').isVisible()
			await page.click('.archive-empty-reset')
			await page.waitForFunction(expected => document.querySelectorAll('.archive-list .article-item').length === expected && !new URL(window.location.href).searchParams.has('q'), initialArchiveItems, { timeout: 5000 })
			const restoredItems = await page.locator('.archive-list .article-item').count()
			if (!emptyVisible || restoredItems !== initialArchiveItems || new URL(page.url()).searchParams.has('q'))
				failures.push(`/archive empty/reset failed: empty=${emptyVisible} restored=${restoredItems}/${initialArchiveItems} url=${page.url()}`)
			await page.locator('[aria-label="按标签筛选"] button.archive-pill', { hasText: '#Nuxt' }).click()
			await page.waitForFunction(() => document.querySelectorAll('.archive-list .article-item').length === 2 && new URL(window.location.href).searchParams.get('tag') === 'Nuxt', undefined, { timeout: 5000 })
			const nuxtTagItems = await page.locator('.archive-list .article-item').count()
			const nuxtTagQuery = new URL(page.url()).searchParams.get('tag')
			if (nuxtTagItems !== 2 || nuxtTagQuery !== 'Nuxt')
				failures.push(`/archive tag pill filter failed: matched=${nuxtTagItems} tag=${nuxtTagQuery}`)

			// Multi-tag AND intersection (?tag=Nuxt,Giscus) + removable active chip sync
			await page.locator('[aria-label="按标签筛选"] button[data-archive-tag="Giscus"]').click()
			await page.waitForFunction(() => new URL(window.location.href).searchParams.get('tag') === 'Nuxt,Giscus' && document.querySelectorAll('.archive-list .article-item').length === 1, undefined, { timeout: 3000 })
			const multiTagItems = await page.locator('.archive-list .article-item').count()
			const activeChipCount = await page.locator('[data-active-tag-chip]').count()
			await page.click('[data-active-tag-chip="Giscus"]')
			await page.waitForFunction(() => new URL(window.location.href).searchParams.get('tag') === 'Nuxt' && document.querySelectorAll('.archive-list .article-item').length === 2, undefined, { timeout: 3000 })
			const afterChipRemoveItems = await page.locator('.archive-list .article-item').count()
			if (multiTagItems !== 1 || activeChipCount !== 2 || afterChipRemoveItems !== nuxtTagItems)
				failures.push(`/archive multi-tag intersection failed: multi=${multiTagItems} chips=${activeChipCount} restored=${afterChipRemoveItems}/${nuxtTagItems}`)

			// Collapsible Archive Insights panel + Top-5 tag filter sync (0 SQLite WASM, zero chart libs)
			await page.click('.archive-reset-btn')
			await page.waitForFunction(expected => document.querySelectorAll('.archive-list .article-item').length === expected, initialArchiveItems, { timeout: 3000 })
			await page.click('button[data-insights-toggle]')
			await page.locator('[data-insights-panel]').waitFor({ state: 'visible', timeout: 3000 })
			const insightsYearRows = await page.locator('[data-insights-year]').count()
			const insightsTagBtns = await page.locator('[data-insights-tag]').count()
			const heatmapCellsInit = await page.locator('[data-insights-heatmap] [data-heatmap-cell]').count()
			const heatmapA11yOk = await page.evaluate(() => {
				const cells = Array.from(document.querySelectorAll('[data-insights-heatmap] [data-heatmap-cell]'))
				return cells.length === 28 && cells.every(el => Boolean(el.getAttribute('title')) && Boolean(el.getAttribute('aria-label')))
			})
			const goalBefore = (await page.locator('[data-goal-target]').textContent())?.trim() || ''
			await page.click('[data-goal-inc]')
			const goalAfterInc = (await page.locator('[data-goal-target]').textContent())?.trim() || ''
			const goalSaved = await page.evaluate(() => localStorage.getItem('sakimu.reader.goal.v1') || '')
			await page.click('[data-goal-dec]')
			const goalRestored = (await page.locator('[data-goal-target]').textContent())?.trim() || ''
			await page.emulateMedia({ media: 'print' })
			const goalControlsPrintDisplay = await page.evaluate(() => {
				const el = document.querySelector('.archive-goal-controls')
				return el ? getComputedStyle(el).display : 'missing'
			})
			await page.emulateMedia({ media: 'screen' })
			if (
				goalBefore !== '4 篇/月'
				|| goalAfterInc !== '5 篇/月'
				|| !goalSaved.includes('"targetCount":5')
				|| goalRestored !== '4 篇/月'
				|| goalControlsPrintDisplay !== 'none'
			) {
				failures.push(`/archive monthly reading goal failed: before="${goalBefore}" after="${goalAfterInc}" saved="${goalSaved}" restored="${goalRestored}" print="${goalControlsPrintDisplay}"`)
			}
			const firstInsightsTag = await page.locator('[data-insights-tag]').first().getAttribute('data-insights-tag')
			if (insightsYearRows < 1 || insightsTagBtns < 1 || !firstInsightsTag || heatmapCellsInit !== 28 || !heatmapA11yOk) {
				failures.push(`/archive insights panel incomplete: years=${insightsYearRows} tags=${insightsTagBtns} heatmapCells=${heatmapCellsInit} heatmapA11y=${heatmapA11yOk}`)
			}
			else {
				await page.locator('[data-insights-tag]').first().click()
				await page.waitForFunction(expectedTag => new URL(window.location.href).searchParams.get('tag') === expectedTag, firstInsightsTag, { timeout: 3000 })
				const syncedPressed = await page.locator(`[data-insights-tag="${firstInsightsTag}"]`).getAttribute('aria-pressed')
				if (syncedPressed !== 'true')
					failures.push(`/archive insights tag click did not sync aria-pressed: tag=${firstInsightsTag} pressed=${syncedPressed}`)
				await page.locator(`[data-insights-tag="${firstInsightsTag}"]`).click()
				await page.waitForFunction(() => !new URL(window.location.href).searchParams.has('tag'), undefined, { timeout: 3000 })
			}
			await page.click('[data-insights-close]')
			await page.locator('[data-insights-panel]').waitFor({ state: 'detached', timeout: 3000 })

			// Year filter pill (?year= bidirectional sync) + Next Reading Queue panel (0 SQLite WASM)
			await page.click('button[data-archive-year="2026"]')
			await page.waitForFunction(() => new URL(window.location.href).searchParams.get('year') === '2026', undefined, { timeout: 3000 })
			const year2026Pressed = await page.locator('button[data-archive-year="2026"]').getAttribute('aria-pressed')
			const year2026Items = await page.locator('.archive-list .article-item').count()
			await page.click('button[data-archive-year="all"]')
			await page.waitForFunction(() => !new URL(window.location.href).searchParams.has('year'), undefined, { timeout: 3000 })
			await page.click('button[data-next-reading-toggle]')
			await page.locator('[data-next-reading-panel]').waitFor({ state: 'visible', timeout: 3000 })
			const nextPanelVisible = await page.locator('[data-next-reading-panel]').isVisible()
			await page.click('[data-next-reading-close]')
			await page.locator('[data-next-reading-panel]').waitFor({ state: 'detached', timeout: 3000 })
			if (year2026Pressed !== 'true' || year2026Items < 3 || !nextPanelVisible)
				failures.push(`/archive year filter or next-reading panel failed: pressed=${year2026Pressed} items=${year2026Items} nextVisible=${nextPanelVisible}`)

			await page.emulateMedia({ media: 'print' })
			const archiveFilterPrintDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('.archive-filter-bar')).display)
			await page.emulateMedia({ media: 'screen' })
			if (archiveFilterPrintDisplay !== 'none')
				failures.push(`/archive @media print did not hide .archive-filter-bar (display=${archiveFilterPrintDisplay})`)

			// @media print check on post page + ReadingProgress + RelatedPosts + PostHeader share & ProsePre collapse/copy feedback
			await page.goto(`${origin}/2026/10005-blog-giscus-comment`, { waitUntil: 'networkidle' })
			const relatedState = await page.evaluate(() => {
				const links = Array.from(document.querySelectorAll('.related-posts a.related-card'))
					.map(a => a.getAttribute('href') || '')
				const progressEl = document.querySelector('.reading-progress')
				return {
					count: links.length,
					links,
					hasSelf: links.includes('/2026/10005-blog-giscus-comment'),
					progressAriaHidden: progressEl?.getAttribute('aria-hidden') ?? null,
				}
			})
			if (relatedState.count < 1 || relatedState.count > 3 || relatedState.hasSelf || relatedState.links[0] !== '/2026/10001-hello-world')
				failures.push(`RelatedPosts check failed on /2026/10005-blog-giscus-comment: ${JSON.stringify(relatedState)}`)
			if (relatedState.progressAriaHidden !== 'true')
				failures.push(`ReadingProgress missing aria-hidden="true": ${JSON.stringify(relatedState)}`)

			// Scroll down to verify GPU-composited scaleX progress bar + live remaining reading time pill
			await page.evaluate(() => window.scrollTo(0, Math.round(document.documentElement.scrollHeight * 0.45)))
			await page.waitForTimeout(120)
			const progressTransform = await page.evaluate(() => {
				const bar = document.querySelector('.reading-progress-bar')
				return bar ? getComputedStyle(bar).transform : ''
			})
			const scaleMatch = matrixScaleXPattern.exec(progressTransform)
			const scaleX = scaleMatch ? Number.parseFloat(scaleMatch[1]) : 0
			if (!Number.isFinite(scaleX) || scaleX <= 0.05 || scaleX > 1.001)
				failures.push(`ReadingProgress scaleX did not advance on scroll: transform="${progressTransform}"`)
			const remainingMidText = (await page.locator('[data-reading-remaining]').textContent())?.trim() || ''
			const remainingMidState = await page.locator('[data-reading-remaining]').getAttribute('data-reading-remaining-state')
			if (!remainingMidText.includes('剩余约') || !remainingMidText.includes('分钟') || remainingMidState !== 'reading')
				failures.push(`ReadingProgress remaining-time mid-scroll check failed: text="${remainingMidText}" state=${remainingMidState}`)

			await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
			await page.waitForTimeout(120)
			const remainingEndText = (await page.locator('[data-reading-remaining]').textContent())?.trim() || ''
			const remainingEndState = await page.locator('[data-reading-remaining]').getAttribute('data-reading-remaining-state')
			if (!remainingEndText.includes('已读完') || remainingEndState !== 'done')
				failures.push(`ReadingProgress remaining-time bottom check failed: text="${remainingEndText}" state=${remainingEndState}`)

			await page.evaluate(() => window.scrollTo(0, 0))
			await page.waitForTimeout(120)
			if (await page.locator('[data-reading-remaining]').count() !== 0)
				failures.push('ReadingProgress remaining-time pill did not hide at top of page')

			const shareBtn = page.locator('.post-header .operations button[type="button"][aria-live="polite"]').first()
			const shareBefore = (await shareBtn.textContent())?.trim()
			await shareBtn.click()
			await page.waitForTimeout(100)
			const shareAfter = (await shareBtn.textContent())?.trim()
			if (shareBefore !== '文字分享' || shareAfter !== '已复制')
				failures.push(`PostHeader share copy feedback failed: before=${shareBefore} after=${shareAfter}`)

			// Heading permalink copy button a11y + clipboard feedback + reading duration badge
			const durationText = (await page.locator('.post-header .reading-duration').textContent())?.trim() || ''
			if (!durationText.includes('分钟'))
				failures.push(`PostHeader reading-duration badge missing: "${durationText}"`)

			// Reader font-size, line-height & focus-mode preference bar + Markdown citation copy E2E
			await page.click('.article-actions button[data-reader-font="large"]')
			const largePressed = await page.locator('.article-actions button[data-reader-font="large"]').getAttribute('aria-pressed')
			const fontCssVar = await page.evaluate(() => document.documentElement.style.getPropertyValue('--article-font-size').trim())
			const savedFontPref = await page.evaluate(() => localStorage.getItem('sakimu.reader.fontSize'))
			if (largePressed !== 'true' || fontCssVar !== '1.1rem' || savedFontPref !== 'large')
				failures.push(`ArticleActions font-size toggle failed: pressed=${largePressed} var=${fontCssVar} saved=${savedFontPref}`)

			await page.click('.article-actions button[data-reader-line-height="relaxed"]')
			const relaxedPressed = await page.locator('.article-actions button[data-reader-line-height="relaxed"]').getAttribute('aria-pressed')
			const lineHeightCssVar = await page.evaluate(() => document.documentElement.style.getPropertyValue('--article-line-height').trim())
			const savedLineHeightPref = await page.evaluate(() => localStorage.getItem('sakimu.reader.lineHeight'))
			if (relaxedPressed !== 'true' || lineHeightCssVar !== '2.05' || savedLineHeightPref !== 'relaxed')
				failures.push(`ArticleActions line-height toggle failed: pressed=${relaxedPressed} var=${lineHeightCssVar} saved=${savedLineHeightPref}`)

			await page.click('.article-actions button[data-action-focus]')
			const focusOnState = await page.evaluate(() => ({
				pressed: document.querySelector('.article-actions button[data-action-focus]')?.getAttribute('aria-pressed'),
				attr: document.documentElement.getAttribute('data-reader-focus'),
				saved: localStorage.getItem('sakimu.reader.focusMode'),
				sidebarDisplay: getComputedStyle(document.querySelector('#blog-sidebar')).display,
				asideDisplay: getComputedStyle(document.querySelector('#blog-aside')).display,
				ovfX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
			}))
			if (focusOnState.pressed !== 'true' || focusOnState.attr !== 'true' || focusOnState.saved !== 'true' || focusOnState.sidebarDisplay !== 'none' || focusOnState.asideDisplay !== 'none' || focusOnState.ovfX > 0)
				failures.push(`ArticleActions focus mode enable failed: ${JSON.stringify(focusOnState)}`)

			await page.click('.article-actions button[data-action-focus]')
			const focusOffState = await page.evaluate(() => ({
				pressed: document.querySelector('.article-actions button[data-action-focus]')?.getAttribute('aria-pressed'),
				attr: document.documentElement.getAttribute('data-reader-focus'),
				saved: localStorage.getItem('sakimu.reader.focusMode'),
				sidebarDisplay: getComputedStyle(document.querySelector('#blog-sidebar')).display,
			}))
			if (focusOffState.pressed !== 'false' || focusOffState.attr !== null || focusOffState.saved !== 'false' || focusOffState.sidebarDisplay === 'none')
				failures.push(`ArticleActions focus mode disable failed: ${JSON.stringify(focusOffState)}`)

			await page.click('.article-actions button[data-action-copy-md]')
			await page.waitForTimeout(100)
			const mdCopyStatus = (await page.locator('.article-actions [role="status"][aria-live="polite"]').textContent())?.trim() || ''
			const copiedMd = await page.evaluate(() => navigator.clipboard.readText())
			if (!mdCopyStatus.includes('Markdown') || !copiedMd.includes('](https://blog.sakimu.com/2026/10005-blog-giscus-comment)'))
				failures.push(`ArticleActions Markdown citation copy failed: status="${mdCopyStatus}" clip="${copiedMd}"`)

			await page.click('.article-actions button[data-action-copy-url]')
			await page.waitForTimeout(100)
			const urlCopyStatus = (await page.locator('.article-actions [role="status"][aria-live="polite"]').textContent())?.trim() || ''
			if (!urlCopyStatus.includes('文章链接'))
				failures.push(`ArticleActions URL copy failed: status="${urlCopyStatus}"`)

			// Multi-format citation panel E2E: toggle -> BibTeX -> GB/T 7714 -> copy -> close (0 SQLite WASM)
			await page.click('.article-actions button[data-action-citation]')
			await page.locator('[data-citation-panel]').waitFor({ state: 'visible', timeout: 3000 })
			await page.click('[data-citation-format="bibtex"]')
			const bibPreview = (await page.locator('[data-citation-preview]').textContent())?.trim() || ''
			await page.click('[data-citation-copy]')
			await page.waitForTimeout(100)
			const copiedBib = await page.evaluate(() => navigator.clipboard.readText())
			const bibStatus = (await page.locator('.article-actions [role="status"][aria-live="polite"]').textContent())?.trim() || ''
			await page.click('[data-citation-format="gbt7714"]')
			const gbtPreview = (await page.locator('[data-citation-preview]').textContent())?.trim() || ''
			if (!bibPreview.includes('@online{') || !copiedBib.includes('@online{') || !bibStatus.includes('BibTeX') || !gbtPreview.includes('[EB/OL]'))
				failures.push(`ArticleActions citation panel failed: bib=${bibPreview.slice(0, 60)} status="${bibStatus}" gbt="${gbtPreview.slice(0, 60)}"`)
			await page.click('.article-actions button[data-action-citation]')
			await page.locator('[data-citation-panel]').waitFor({ state: 'detached', timeout: 3000 })

			// Local study-notes drawer E2E: write -> save -> copy Markdown -> reload persistence (0 SQLite WASM)
			await page.click('.article-actions button[data-action-notes]')
			await page.locator('[data-notes-panel]').waitFor({ state: 'visible', timeout: 3000 })
			const sampleNoteText = '关键记录：<script>safe</script>\n第二行要点'
			await page.fill('[data-notes-input]', sampleNoteText)
			const counterText = (await page.locator('[data-notes-counter]').textContent())?.trim() || ''
			await page.click('[data-notes-save]')
			await page.waitForTimeout(100)
			const savedNotesRaw = await page.evaluate(() => localStorage.getItem('sakimu.reader.notes') || '')
			const notesBtnAfterSave = (await page.locator('.article-actions button[data-action-notes]').textContent())?.trim() || ''
			await page.click('[data-notes-copy]')
			await page.waitForTimeout(100)
			const copiedNoteMd = await page.evaluate(() => navigator.clipboard.readText())
			if (!counterText.includes('/ 2000') || !savedNotesRaw.includes('/2026/10005-blog-giscus-comment') || !notesBtnAfterSave.includes('已记') || !copiedNoteMd.includes('## 学习笔记') || !copiedNoteMd.includes('&lt;script&gt;safe&lt;/script&gt;'))
				failures.push(`ArticleActions notes save/copy failed: counter="${counterText}" btn="${notesBtnAfterSave}" clip="${copiedNoteMd.slice(0, 80)}"`)
			await page.reload({ waitUntil: 'networkidle' })
			await page.click('.article-actions button[data-action-notes]')
			await page.locator('[data-notes-panel]').waitFor({ state: 'visible', timeout: 3000 })
			const reloadedNoteVal = await page.locator('[data-notes-input]').inputValue()
			if (reloadedNoteVal !== sampleNoteText)
				failures.push(`ArticleActions note did not persist across reload: got "${reloadedNoteVal}"`)
			await page.click('.article-actions button[data-action-notes]')
			await page.locator('[data-notes-panel]').waitFor({ state: 'detached', timeout: 3000 })

			// Local key-takeaways study checklist E2E: add -> toggle done -> persist in localStorage (0 SQLite WASM)
			await page.click('.article-actions button[data-action-checklist]')
			await page.locator('[data-checklist-panel]').waitFor({ state: 'visible', timeout: 3000 })
			await page.fill('[data-checklist-input]', '复核 Giscus <b>配置</b>')
			await page.click('[data-checklist-add]')
			await page.locator('[data-checklist-item]').first().waitFor({ state: 'visible', timeout: 3000 })
			await page.locator('[data-checklist-toggle]').first().click()
			const chkBtnText = (await page.locator('.article-actions button[data-action-checklist]').textContent())?.trim() || ''
			const chkStored = await page.evaluate(() => localStorage.getItem('sakimu.reader.checklist.v1') || '')
			if (!chkBtnText.includes('1/1') || !chkStored.includes('/2026/10005-blog-giscus-comment'))
				failures.push(`ArticleActions checklist add/toggle failed: btn="${chkBtnText}" stored="${chkStored}"`)
			await page.click('.article-actions button[data-action-checklist]')
			await page.locator('[data-checklist-panel]').waitFor({ state: 'detached', timeout: 3000 })

			// One-click copy share brief E2E (with saved R71 study note excerpt, HTML-escaped)
			await page.click('.article-actions button[data-action-copy-brief]')
			await page.waitForTimeout(100)
			const briefWithNote = await page.evaluate(() => navigator.clipboard.readText())
			const briefWithNoteStatus = (await page.locator('.article-actions [role="status"][aria-live="polite"]').textContent())?.trim() || ''
			if (
				!briefWithNote.includes('全文链接：https://blog.sakimu.com/2026/10005-blog-giscus-comment')
				|| !briefWithNote.includes('笔记摘录：')
				|| !briefWithNote.includes('&lt;script&gt;safe&lt;/script&gt;')
				|| briefWithNote.includes('<script>')
				|| !briefWithNoteStatus.includes('已复制分享摘要（含笔记摘录）')
			) {
				failures.push(`ArticleActions copy share brief (with note) failed: status="${briefWithNoteStatus}" clip="${briefWithNote.slice(0, 120)}"`)
			}

			// Local reading bookmarks + history + fontSize backup/restore E2E on /archive (0 SQLite WASM)
			let bookmarkWasmHits = 0
			const onBookmarkReq = (req) => {
				const u = req.url().toLowerCase()
				if (u.includes('sqlite') || u.includes('sql_dump'))
					bookmarkWasmHits++
			}
			page.on('request', onBookmarkReq)
			await page.click('.article-actions button[data-action-bookmark]')
			const bmPressed = await page.locator('.article-actions button[data-action-bookmark]').getAttribute('aria-pressed')
			const bmStored = await page.evaluate(() => localStorage.getItem('sakimu.reader.bookmarks') || '')
			if (bmPressed !== 'true' || !bmStored.includes('/2026/10005-blog-giscus-comment'))
				failures.push(`ArticleActions bookmark toggle failed: pressed=${bmPressed} stored=${bmStored}`)
			await page.locator('aside#blog-sidebar a[href="/archive"]').first().click()
			await page.waitForURL(`${origin}/archive`, { timeout: 8000 })
			// Reading history resume strip E2E (recorded passively from article 10005 scroll -> visible on /archive)
			await page.locator('[data-archive-history]').waitFor({ state: 'visible', timeout: 5000 })
			const histLinkHref = await page.locator('[data-archive-history] a.archive-history-link').first().getAttribute('href')
			const histBadge = (await page.locator('[data-archive-history] .archive-history-badge').first().textContent())?.trim() || ''
			if (histLinkHref !== '/2026/10005-blog-giscus-comment' || !histBadge.includes('已读'))
				failures.push(`/archive reading history strip invalid: href=${histLinkHref} badge="${histBadge}"`)

			// Export reader backup JSON -> clear local data -> paste & restore -> verify bookmarks, history & fontSize restored (0 SQLite WASM)
			await page.click('[data-backup-export]')
			await page.waitForTimeout(100)
			const exportedBackupJson = await page.evaluate(() => navigator.clipboard.readText())
			const backupExportStatus = (await page.locator('[data-backup-status]').textContent())?.trim() || ''
			if (!exportedBackupJson.includes('"blog-reader-backup-1"') || !exportedBackupJson.includes('"large"') || !exportedBackupJson.includes('"relaxed"') || !exportedBackupJson.includes('"notes"') || !exportedBackupJson.includes('关键记录') || !backupExportStatus.includes('已复制阅读数据备份'))
				failures.push(`/archive backup export failed: status="${backupExportStatus}" json=${exportedBackupJson.slice(0, 120)}`)

			await page.click('[data-archive-history-clear]')
			await page.locator('[data-archive-history]').waitFor({ state: 'detached', timeout: 5000 })
			const histClearStatus = (await page.locator('[data-archive-history-status]').textContent())?.trim() || ''
			if (!histClearStatus.includes('已清空'))
				failures.push(`/archive reading history clear status missing: "${histClearStatus}"`)

			// 28-day reading heatmap & streak live sync on /archive (after clear -> 0 streak; after backup restore -> populated)
			await page.click('button[data-insights-toggle]')
			await page.locator('[data-insights-heatmap]').waitFor({ state: 'visible', timeout: 3000 })
			const heatmapClearedState = await page.evaluate(() => {
				const cells = Array.from(document.querySelectorAll('[data-insights-heatmap] [data-heatmap-cell]'))
				const last = cells.at(-1)
				return {
					count: cells.length,
					todayLevel: last?.getAttribute('data-heatmap-level') ?? '',
					streak: document.querySelector('[data-streak-current]')?.textContent?.trim() ?? '',
					active7: document.querySelector('[data-streak-7d]')?.textContent?.trim() ?? '',
					finished28: document.querySelector('[data-streak-finished]')?.textContent?.trim() ?? '',
				}
			})
			if (
				heatmapClearedState.count !== 28
				|| heatmapClearedState.todayLevel !== '0'
				|| heatmapClearedState.streak !== '当前连击 0 天'
				|| heatmapClearedState.active7 !== '近 7 日活跃 0 天'
				|| heatmapClearedState.finished28 !== '28 天完读 0 篇'
			) {
				failures.push(`/archive heatmap cleared state mismatch: ${JSON.stringify(heatmapClearedState)}`)
			}

			await page.evaluate(() => {
				localStorage.removeItem('sakimu.reader.bookmarks')
				localStorage.removeItem('sakimu.reader.history')
				localStorage.removeItem('sakimu.reader.notes')
				localStorage.setItem('sakimu.reader.fontSize', 'normal')
				localStorage.setItem('sakimu.reader.lineHeight', 'normal')
				document.documentElement.style.setProperty('--article-font-size', '1rem')
				document.documentElement.style.setProperty('--article-line-height', '1.8')
			})
			await page.click('[data-backup-toggle]')
			await page.locator('[data-backup-panel]').waitFor({ state: 'visible', timeout: 5000 })
			await page.fill('#archive-backup-input', '{invalid')
			await page.locator('[data-backup-error]').waitFor({ state: 'visible', timeout: 3000 })
			await page.fill('#archive-backup-input', exportedBackupJson)
			await page.locator('[data-backup-preview]').waitFor({ state: 'visible', timeout: 3000 })
			const exportedObj = JSON.parse(exportedBackupJson)
			const expectedHistCount = Array.isArray(exportedObj.history) ? exportedObj.history.length : 0
			const previewTxt = (await page.locator('[data-backup-preview]').textContent())?.trim() || ''
			if (expectedHistCount < 1 || !previewTxt.includes('收藏 1 篇') || !previewTxt.includes(`阅读历史 ${expectedHistCount} 条`) || !previewTxt.includes('笔记 1 篇') || !previewTxt.includes('偏大') || !previewTxt.includes('宽松'))
				failures.push(`/archive backup preview mismatch: "${previewTxt}" (expected history=${expectedHistCount})`)
			await page.click('[data-backup-apply]')
			await page.locator('[data-archive-history]').waitFor({ state: 'visible', timeout: 5000 })
			const heatmapRestoredState = await page.evaluate(() => {
				const cells = Array.from(document.querySelectorAll('[data-insights-heatmap] [data-heatmap-cell]'))
				const last = cells.at(-1)
				return {
					count: cells.length,
					todayLevel: Number(last?.getAttribute('data-heatmap-level') ?? '0'),
					streak: document.querySelector('[data-streak-current]')?.textContent?.trim() ?? '',
					active7: document.querySelector('[data-streak-7d]')?.textContent?.trim() ?? '',
					finished28: document.querySelector('[data-streak-finished]')?.textContent?.trim() ?? '',
				}
			})
			if (
				heatmapRestoredState.count !== 28
				|| heatmapRestoredState.todayLevel < 1
				|| heatmapRestoredState.streak !== '当前连击 1 天'
				|| heatmapRestoredState.active7 !== '近 7 日活跃 1 天'
				|| !heatmapRestoredState.finished28.includes('1 篇')
			) {
				failures.push(`/archive heatmap restored sync mismatch: ${JSON.stringify(heatmapRestoredState)}`)
			}

			// Category mastery & remaining reading-time matrix inside #archive-insights-panel + click-to-filter E2E
			const masteryMatrixInfo = await page.evaluate(() => {
				const rows = Array.from(document.querySelectorAll('[data-insights-category-matrix] [data-mastery-category]'))
				const totalFromRows = rows.reduce((sum, el) => sum + Number(el.getAttribute('data-mastery-total') || '0'), 0)
				const filterableFirst = document.querySelector('[data-insights-category-matrix] button[data-mastery-category]')
				return {
					rowCount: rows.length,
					totalFromRows,
					archiveCount: document.querySelectorAll('.archive-list .article-item').length,
					firstCat: filterableFirst?.getAttribute('data-mastery-category') ?? '',
					firstTotal: Number(filterableFirst?.getAttribute('data-mastery-total') || '0'),
				}
			})
			if (
				masteryMatrixInfo.rowCount < 1
				|| masteryMatrixInfo.totalFromRows !== masteryMatrixInfo.archiveCount
				|| !masteryMatrixInfo.firstCat
				|| masteryMatrixInfo.firstTotal < 1
			) {
				failures.push(`/archive category mastery matrix conservation mismatch: ${JSON.stringify(masteryMatrixInfo)}`)
			}
			else {
				const firstCatBtn = page.locator('[data-insights-category-matrix] button[data-mastery-category]').first()
				await firstCatBtn.click()
				await page.waitForFunction(
					({ expectedCount }) =>
						window.location.search.includes('category=')
						&& document.querySelectorAll('.archive-list .article-item').length === expectedCount,
					{ expectedCount: masteryMatrixInfo.firstTotal },
					{ timeout: 5000 },
				)
				const pressedAfterClick = await firstCatBtn.getAttribute('aria-pressed')
				await firstCatBtn.click()
				await page.waitForFunction(
					({ expectedAll }) =>
						!window.location.search.includes('category=')
						&& document.querySelectorAll('.archive-list .article-item').length === expectedAll,
					{ expectedAll: masteryMatrixInfo.archiveCount },
					{ timeout: 5000 },
				)
				if (pressedAfterClick !== 'true')
					failures.push(`/archive category mastery click-to-filter aria-pressed failed: got "${pressedAfterClick}"`)
			}

			// Tag co-occurrence / topic-bridge explorer inside #archive-insights-panel (click applies ?tag=tagA,tagB)
			const clusterBtnCount = await page.locator('[data-insights-tag-clusters] [data-tag-cluster-pair]').count()
			if (clusterBtnCount < 1) {
				failures.push(`/archive tag-clusters explorer expected >= 1 bridge button, got ${clusterBtnCount}`)
			}
			else {
				const firstClusterBtn = page.locator('[data-insights-tag-clusters] [data-tag-cluster-pair]').first()
				const expectedPair = (await firstClusterBtn.getAttribute('data-tag-cluster-pair')) || ''
				await firstClusterBtn.click()
				await page.waitForFunction(
					pair => new URL(window.location.href).searchParams.get('tag') === pair,
					expectedPair,
					{ timeout: 5000 },
				)
				const clusterPressed = await firstClusterBtn.getAttribute('aria-pressed')
				await firstClusterBtn.click()
				await page.waitForFunction(() => !new URL(window.location.href).searchParams.has('tag'), undefined, { timeout: 5000 })
				if (clusterPressed !== 'true')
					failures.push(`/archive tag-cluster click did not sync aria-pressed: pair="${expectedPair}" pressed="${clusterPressed}"`)
			}

			// Unified Reader Knowledge Pack Markdown copy & download inside #archive-insights-panel (0 SQLite WASM)
			await page.click('[data-knowledge-pack-copy]')
			await page.waitForTimeout(100)
			const kpClip = await page.evaluate(() => navigator.clipboard.readText())
			const kpCopyStatus = (await page.locator('[data-knowledge-pack-status]').textContent())?.trim() || ''
			await page.click('[data-knowledge-pack-download]')
			const kpDlStatus = (await page.locator('[data-knowledge-pack-status]').textContent())?.trim() || ''
			if (
				!kpClip.includes('个人阅读知识汇总')
				|| !kpClip.includes('## 1. 月度目标与近 28 天阅读节律')
				|| !kpClip.includes('## 2. 分类掌握度与剩余时长矩阵')
				|| !kpClip.includes('## 3. 收藏文章与学习笔记')
				|| !kpClip.includes('&lt;script&gt;safe&lt;/script&gt;')
				|| !kpClip.includes('- [x] 复核 Giscus &lt;b&gt;配置&lt;/b&gt;')
				|| kpClip.includes('<script>')
				|| kpClip.includes('<b>')
				|| !kpCopyStatus.includes('已复制知识汇总 Markdown')
				|| !kpDlStatus.includes('sakimu-knowledge-pack.md')
			) {
				failures.push(`/archive knowledge pack export failed: copy="${kpCopyStatus}" dl="${kpDlStatus}" clip="${kpClip.slice(0, 120)}"`)
			}

			await page.click('[data-insights-close]')
			await page.locator('[data-insights-panel]').waitFor({ state: 'detached', timeout: 3000 })
			const restoredFontPref = await page.evaluate(() => localStorage.getItem('sakimu.reader.fontSize'))
			const restoredFontVar = await page.evaluate(() => document.documentElement.style.getPropertyValue('--article-font-size').trim())
			const restoredLineHeightPref = await page.evaluate(() => localStorage.getItem('sakimu.reader.lineHeight'))
			const restoredLineHeightVar = await page.evaluate(() => document.documentElement.style.getPropertyValue('--article-line-height').trim())
			const restoredNotesRaw = await page.evaluate(() => localStorage.getItem('sakimu.reader.notes') || '')
			const restoredStatus = (await page.locator('[data-backup-status]').textContent())?.trim() || ''
			if (restoredFontPref !== 'large' || restoredFontVar !== '1.1rem' || restoredLineHeightPref !== 'relaxed' || restoredLineHeightVar !== '2.05' || !restoredNotesRaw.includes('关键记录') || !restoredStatus.includes('已恢复阅读数据'))
				failures.push(`/archive backup restore failed: font=${restoredFontPref} var=${restoredFontVar} lh=${restoredLineHeightPref} lhVar=${restoredLineHeightVar} status="${restoredStatus}"`)

			await page.click('[data-archive-history-clear]')
			await page.locator('[data-archive-history]').waitFor({ state: 'detached', timeout: 5000 })

			await page.waitForFunction(() => (document.querySelector('button[data-archive-bookmarks]')?.textContent || '').includes('1'), undefined, { timeout: 5000 })
			await page.click('button[data-archive-bookmarks]')
			await page.waitForFunction(() => document.querySelectorAll('.archive-list .article-item').length === 1, undefined, { timeout: 5000 })
			const bmOnlyHref = await page.locator('.archive-list .article-item a[href]').first().getAttribute('href')
			if (bmOnlyHref !== '/2026/10005-blog-giscus-comment')
				failures.push(`/archive bookmarked-only filter expected 10005, got ${bmOnlyHref}`)

			// Reading state ('noted' / 'unread' / 'all') + duration filter pills + study-notes notebook panel + Markdown export (0 SQLite WASM)
			await page.click('button[data-archive-reading-state="noted"]')
			await page.waitForFunction(() => document.querySelectorAll('.archive-list .article-item').length === 1, undefined, { timeout: 5000 })
			const notedOnlyHref = await page.locator('.archive-list .article-item a[href]').first().getAttribute('href')
			if (notedOnlyHref !== '/2026/10005-blog-giscus-comment')
				failures.push(`/archive noted-only filter expected 10005, got ${notedOnlyHref}`)

			await page.click('button[data-notebook-toggle]')
			await page.locator('[data-notebook-panel]').waitFor({ state: 'visible', timeout: 3000 })
			await page.fill('[data-notebook-search]', '关键记录')
			const nbMatchedCount = await page.locator('[data-notebook-item="/2026/10005-blog-giscus-comment"]').count()
			await page.click('button[data-notebook-copy]')
			await page.waitForTimeout(100)
			const nbClip = await page.evaluate(() => navigator.clipboard.readText())
			const nbCopyStatus = (await page.locator('[data-notebook-status]').textContent())?.trim() || ''
			await page.click('button[data-notebook-download]')
			const nbDlStatus = (await page.locator('[data-notebook-status]').textContent())?.trim() || ''
			if (nbMatchedCount !== 1 || !nbClip.includes('个人学习笔记本') || !nbClip.includes('&lt;script&gt;safe&lt;/script&gt;') || !nbCopyStatus.includes('已复制 Markdown 学习笔记本') || !nbDlStatus.includes('sakimu-study-notebook.md'))
				failures.push(`/archive study notebook search/export failed: matched=${nbMatchedCount} copy="${nbCopyStatus}" dl="${nbDlStatus}"`)
			await page.fill('[data-notebook-search]', '')
			await page.click('button[data-notebook-toggle]')
			await page.locator('[data-notebook-panel]').waitFor({ state: 'detached', timeout: 3000 })

			await page.click('button[data-archive-reading-state="unread"]')
			await page.waitForFunction(() => document.querySelectorAll('.archive-list .article-item').length >= 1, undefined, { timeout: 5000 })
			await page.click('button[data-archive-reading-state="all"]')
			await page.click('button[data-archive-duration="quick"]')
			const quickPressed = await page.locator('button[data-archive-duration="quick"]').getAttribute('aria-pressed')
			await page.click('button[data-archive-duration="all"]')
			await page.click('button[data-reading-list-copy]')
			await page.waitForTimeout(100)
			const digestClip = await page.evaluate(() => navigator.clipboard.readText())
			const digestCopyStatus = (await page.locator('[data-reading-list-status]').textContent())?.trim() || ''
			await page.click('button[data-reading-list-download]')
			const digestDlStatus = (await page.locator('[data-reading-list-status]').textContent())?.trim() || ''
			if (quickPressed !== 'true' || !digestClip.includes('个人阅读清单') || !digestClip.includes('> 笔记：关键记录：&lt;script&gt;safe&lt;/script&gt;') || !digestCopyStatus.includes('已复制 Markdown 阅读清单') || !digestDlStatus.includes('sakimu-reading-list.md'))
				failures.push(`/archive reading-state/duration/digest export failed: quick=${quickPressed} copyStatus="${digestCopyStatus}" dlStatus="${digestDlStatus}"`)

			// In-place note deletion inside /archive study notebook panel syncs to localStorage & article page (0 SQLite WASM)
			await page.click('button[data-notebook-toggle]')
			await page.locator('[data-notebook-panel]').waitFor({ state: 'visible', timeout: 3000 })
			await page.click('button[data-notebook-delete="/2026/10005-blog-giscus-comment"]')
			await page.locator('[data-notebook-empty]').waitFor({ state: 'visible', timeout: 3000 })
			const nbDeletedRaw = await page.evaluate(() => localStorage.getItem('sakimu.reader.notes') || '')
			if (nbDeletedRaw.includes('/2026/10005-blog-giscus-comment'))
				failures.push(`/archive study notebook delete did not persist: stored="${nbDeletedRaw}"`)
			await page.click('button[data-notebook-toggle]')
			await page.locator('[data-notebook-panel]').waitFor({ state: 'detached', timeout: 3000 })

			// Populated Next Reading Queue after bookmarking /2026/10005-blog-giscus-comment
			await page.click('button[data-next-reading-toggle]')
			await page.locator('[data-next-reading-panel]').waitFor({ state: 'visible', timeout: 3000 })
			const nextItemsPopulated = await page.locator('[data-next-reading-item]').count()
			await page.click('[data-next-reading-close]')
			await page.locator('[data-next-reading-panel]').waitFor({ state: 'detached', timeout: 3000 })
			if (nextItemsPopulated < 1)
				failures.push(`/archive populated next-reading queue expected >= 1 item, got ${nextItemsPopulated}`)

			await page.click('button[data-archive-bookmarks]')
			await page.click('.archive-reset-btn')
			await page.waitForFunction(() => document.querySelectorAll('.archive-list .article-item').length >= 3, undefined, { timeout: 5000 })
			await page.locator('a[href="/2026/10005-blog-giscus-comment"]').first().click()
			await page.waitForURL(`${origin}/2026/10005-blog-giscus-comment`, { timeout: 8000 })
			const largeAfterRestore = await page.locator('.article-actions button[data-reader-font="large"]').getAttribute('aria-pressed')
			const relaxedAfterRestore = await page.locator('.article-actions button[data-reader-line-height="relaxed"]').getAttribute('aria-pressed')
			if (largeAfterRestore !== 'true' || relaxedAfterRestore !== 'true')
				failures.push(`Restored fontSize=large / lineHeight=relaxed did not reflect on article page: font=${largeAfterRestore} lh=${relaxedAfterRestore}`)
			await page.click('.article-actions button[data-reader-font="normal"]')
			await page.click('.article-actions button[data-reader-line-height="normal"]')
			const notesBtnAfterArchiveDelete = (await page.locator('.article-actions button[data-action-notes]').textContent())?.trim() || ''
			if (notesBtnAfterArchiveDelete !== '笔记')
				failures.push(`ArticleActions notes state did not sync after /archive notebook delete: btn="${notesBtnAfterArchiveDelete}"`)
			await page.click('.article-actions button[data-action-checklist]')
			await page.locator('[data-checklist-panel]').waitFor({ state: 'visible', timeout: 3000 })
			await page.click('[data-checklist-clear]')
			await page.locator('[data-checklist-empty]').waitFor({ state: 'visible', timeout: 3000 })
			await page.click('.article-actions button[data-action-checklist]')
			await page.locator('[data-checklist-panel]').waitFor({ state: 'detached', timeout: 3000 })
			// Copy share brief without note after note deletion
			await page.click('.article-actions button[data-action-copy-brief]')
			await page.waitForTimeout(100)
			const briefNoNote = await page.evaluate(() => navigator.clipboard.readText())
			const briefNoNoteStatus = (await page.locator('.article-actions [role="status"][aria-live="polite"]').textContent())?.trim() || ''
			if (briefNoNote.includes('笔记摘录：') || !briefNoNote.includes('全文链接：') || briefNoNoteStatus !== '已复制分享摘要')
				failures.push(`ArticleActions copy share brief (without note) failed: status="${briefNoNoteStatus}" clip="${briefNoNote.slice(0, 120)}"`)
			await page.click('.article-actions button[data-action-bookmark]')
			const bmPressedAfter = await page.locator('.article-actions button[data-action-bookmark]').getAttribute('aria-pressed')

			// Article keyboard shortcuts E2E: b (bookmark toggle), n (notes toggle), ? (help dialog), Esc (close) — ignored inside textarea
			await page.keyboard.press('b')
			const bmAfterKeyB = await page.locator('.article-actions button[data-action-bookmark]').getAttribute('aria-pressed')
			await page.keyboard.press('b')
			const bmRestoredKeyB = await page.locator('.article-actions button[data-action-bookmark]').getAttribute('aria-pressed')
			await page.keyboard.press('n')
			await page.locator('[data-notes-panel]').waitFor({ state: 'visible', timeout: 3000 })
			await page.locator('[data-notes-input]').focus()
			await page.keyboard.type('bn?')
			const notesDraftWhileFocused = await page.locator('[data-notes-input]').inputValue()
			const helpWhileInputFocused = await page.locator('[data-shortcuts-dialog]').count()
			await page.locator('[data-notes-input]').fill('')
			await page.locator('[data-notes-input]').evaluate(el => el.blur())
			await page.keyboard.press('n')
			await page.locator('[data-notes-panel]').waitFor({ state: 'detached', timeout: 3000 })
			await page.keyboard.press('?')
			await page.locator('[data-shortcuts-dialog]').waitFor({ state: 'visible', timeout: 3000 })
			const helpDialogRole = await page.locator('[data-shortcuts-dialog]').getAttribute('role')
			await page.keyboard.press('Escape')
			await page.locator('[data-shortcuts-dialog]').waitFor({ state: 'detached', timeout: 3000 })
			if (
				bmAfterKeyB !== 'true'
				|| bmRestoredKeyB !== 'false'
				|| notesDraftWhileFocused !== 'bn?'
				|| helpWhileInputFocused !== 0
				|| helpDialogRole !== 'dialog'
			) {
				failures.push(`Article keyboard shortcuts E2E failed: b=${bmAfterKeyB}/${bmRestoredKeyB} draft="${notesDraftWhileFocused}" helpInInput=${helpWhileInputFocused} role=${helpDialogRole}`)
			}

			page.off('request', onBookmarkReq)
			if (bmPressedAfter !== 'false' || bookmarkWasmHits > 0)
				failures.push(`Bookmark unbookmark/WASM check failed: pressedAfter=${bmPressedAfter} wasmHits=${bookmarkWasmHits}`)

			// Copy Markdown TOC outline button E2E on article with >=2 headings
			const outlineBtn = page.locator('[data-action-copy-outline]')
			const outlineBtnCount = await outlineBtn.count()
			if (outlineBtnCount !== 1) {
				failures.push(`Article copy-outline button missing on 10005 (count=${outlineBtnCount})`)
			}
			else {
				await outlineBtn.click()
				await page.waitForTimeout(100)
				const outlineStatus = (await page.locator('.article-actions [role="status"][aria-live="polite"]').textContent())?.trim() || ''
				if (!outlineStatus.includes('已复制目录大纲'))
					failures.push(`Article copy-outline status failed: got "${outlineStatus}"`)
			}

			// /tags knowledge explorer E2E: search filter, empty reset, 3 sort pills, reading coverage & archive link
			await page.goto(`${origin}/tags`, { waitUntil: 'networkidle' })
			await page.waitForTimeout(150)
			const initialTagRows = await page.locator('[data-tag-explorer-grid] [data-tag-row]').count()
			const firstTagHref = await page.locator('[data-tag-explorer-grid] [data-tag-link]').first().getAttribute('href')
			await page.locator('[data-tag-sort="recent"]').click()
			const recentPressed = await page.locator('[data-tag-sort="recent"]').getAttribute('aria-pressed')
			await page.locator('[data-tag-sort="duration"]').click()
			const durationPressed = await page.locator('[data-tag-sort="duration"]').getAttribute('aria-pressed')
			await page.locator('[data-tag-sort="count"]').click()
			await page.fill('[data-tag-search]', 'zzzz-no-such-tag-r83')
			const emptyTagCount = await page.locator('[data-tag-explorer-grid] [data-tag-row]').count()
			await page.locator('[data-tag-explorer-reset]').click()
			const restoredTagRows = await page.locator('[data-tag-explorer-grid] [data-tag-row]').count()
			const tagsStatusText = (await page.locator('[data-tag-explorer-status]').textContent())?.trim() || ''
			if (
				initialTagRows < 1
				|| !firstTagHref?.startsWith('/archive?tag=')
				|| recentPressed !== 'true'
				|| durationPressed !== 'true'
				|| emptyTagCount !== 0
				|| restoredTagRows !== initialTagRows
				|| !tagsStatusText.includes(`当前显示 ${initialTagRows} / ${initialTagRows}`)
			) {
				failures.push(`/tags explorer E2E failed: init=${initialTagRows} href=${firstTagHref} recent=${recentPressed} dur=${durationPressed} empty=${emptyTagCount} restored=${restoredTagRows} status="${tagsStatusText}"`)
			}
			await page.goto(`${origin}/2026/10005-blog-giscus-comment`, { waitUntil: 'networkidle' })
			await page.waitForTimeout(150)
			const headingCopyBtn = page.locator('article :is(h2, h3) button.heading-copy-btn[type="button"]').first()
			const headingLabelBefore = await headingCopyBtn.getAttribute('aria-label')
			await headingCopyBtn.click()
			await page.waitForTimeout(100)
			const headingLabelAfter = await headingCopyBtn.getAttribute('aria-label')
			const headingLiveText = (await headingCopyBtn.locator('[role="status"][aria-live="polite"]').textContent())?.trim() || ''
			if (headingLabelBefore !== '复制本节链接' || headingLabelAfter !== '已复制本节链接' || headingLiveText !== '已复制本节链接')
				failures.push(`HeadingPermalink copy failed: before=${headingLabelBefore} after=${headingLabelAfter} live="${headingLiveText}"`)

			// Prev/Next surround nav semantic landmark & deterministic older link
			const olderHref = await page.locator('nav.surround-post[aria-label="文章上下篇导航"] a.surround-link[href]').first().getAttribute('href')
			if (olderHref !== '/2026/10004-weixin-hermes-bot')
				failures.push(`PostSurround deterministic older link failed on 10005: got "${olderHref}"`)

			// Article Category Learning-Path Progression bar E2E (0 SQLite WASM, archive deep link & next-unread)
			const progVisible = await page.locator('[data-category-progression]').isVisible()
			const progStats = (await page.locator('[data-progression-stats]').textContent())?.trim() || ''
			const progArchiveHref = await page.locator('[data-progression-archive-link]').getAttribute('href')
			if (!progVisible || !progStats.includes('已完读') || !progArchiveHref?.startsWith('/archive'))
				failures.push(`PostCategoryProgression E2E failed on 10005: visible=${progVisible} stats="${progStats}" href="${progArchiveHref}"`)
			const toggleBtn = page.locator('.z-codeblock button.toggle-btn').first()
			const toggleType = await toggleBtn.getAttribute('type')
			const expandedBefore = await toggleBtn.getAttribute('aria-expanded')
			await toggleBtn.click()
			const expandedAfter = await toggleBtn.getAttribute('aria-expanded')
			await toggleBtn.click()
			const expandedFinal = await toggleBtn.getAttribute('aria-expanded')
			if (toggleType !== 'button' || expandedBefore !== 'false' || expandedAfter !== 'true' || expandedFinal !== 'false')
				failures.push(`ProsePre collapse toggle failed: type=${toggleType} before=${expandedBefore} after=${expandedAfter} final=${expandedFinal}`)

			const wrapBtn = page.locator('.z-codeblock .operations button[aria-pressed]').first()
			const wrapBefore = await wrapBtn.getAttribute('aria-pressed')
			await wrapBtn.click()
			const wrapAfter = await wrapBtn.getAttribute('aria-pressed')
			if (wrapBefore !== 'false' || wrapAfter !== 'true')
				failures.push(`ProsePre wrap aria-pressed toggle failed: before=${wrapBefore} after=${wrapAfter}`)

			const lineNumBtn = page.locator('.z-codeblock .operations button[data-action-line-numbers]').first()
			const lineNumBefore = await lineNumBtn.getAttribute('aria-pressed')
			await lineNumBtn.click()
			const lineNumAfter = await lineNumBtn.getAttribute('aria-pressed')
			const preAttrAfter = await page.locator('.z-codeblock pre.shiki').first().getAttribute('data-line-numbers')
			await lineNumBtn.click()
			const lineNumRestored = await lineNumBtn.getAttribute('aria-pressed')
			if (lineNumBefore !== 'true' || lineNumAfter !== 'false' || preAttrAfter !== 'off' || lineNumRestored !== 'true')
				failures.push(`ProsePre line-numbers toggle failed: before=${lineNumBefore} after=${lineNumAfter} attr=${preAttrAfter} restored=${lineNumRestored}`)

			const copyBtn = page.locator('.z-codeblock .operations button[aria-live="polite"]').first()
			const copyLabelBefore = await copyBtn.getAttribute('aria-label')
			const copyBefore = (await copyBtn.textContent())?.trim()
			await copyBtn.click()
			await page.waitForTimeout(100)
			const copyAfter = (await copyBtn.textContent())?.trim()
			const copyLabelAfter = await copyBtn.getAttribute('aria-label')
			if (copyBefore !== '复制' || copyAfter !== '已复制' || copyLabelBefore !== '复制代码' || copyLabelAfter !== '已复制代码')
				failures.push(`ProsePre copy feedback failed: before=${copyBefore} after=${copyAfter} labelBefore=${copyLabelBefore} labelAfter=${copyLabelAfter}`)

			await page.emulateMedia({ media: 'print' })
			const printCheck = await page.evaluate(() => {
				const hidden = ['.site-scene', '#blog-sidebar', '#blog-aside', '#blog-panel', '.skip-link', '.blog-footer', '.z-comment', '.reading-progress', '.article-actions', '.heading-copy-btn', '.category-progression', '.related-posts', '.surround-post']
				const visibleSelectors = hidden.filter((sel) => {
					const el = document.querySelector(sel)
					return el && getComputedStyle(el).display !== 'none'
				})
				const bg = getComputedStyle(document.querySelector('#main-content')).backgroundColor
				return {
					ok: visibleSelectors.length === 0 && bg === 'rgb(255, 255, 255)',
					visibleSelectors,
					bg,
				}
			})
			if (!printCheck.ok)
				failures.push(`@media print check failed: ${JSON.stringify(printCheck)}`)

			// Full SPA navigation -> 0 sqlite/sql_dump requests
			await page.emulateMedia({ media: 'screen' })
			let spaWasmHits = 0
			page.on('request', (req) => {
				if (req.url().toLowerCase().includes('sqlite') || req.url().includes('sql_dump'))
					spaWasmHits++
			})
			await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
			for (const [sel, expected] of [
				['a[href="/archive"]', '/archive'],
				['a[href="/tags"]', '/tags'],
				['a[href="/archive"]', '/archive'],
				['a[href="/2026/10005-blog-giscus-comment"]', '/2026/10005-blog-giscus-comment'],
				['nav.surround-post a[href="/2026/10004-weixin-hermes-bot"]', '/2026/10004-weixin-hermes-bot'],
				['a[href="/link"]', '/link'],
				['a[href="/tools"]', '/tools'],
				['a[href="/servers"]', '/servers'],
				['aside#blog-sidebar a[href="/"]', '/'],
			]) {
				await page.locator(sel).first().click()
				await page.waitForURL(`${origin}${expected}`, { timeout: 8000 })
			}
			if (spaWasmHits > 0)
				failures.push(`Full SPA navigation unexpectedly fetched sqlite/sql_dump (${spaWasmHits})`)

			// 404 catch-all recovery check (direct 404.html -> 返回主页 & 浏览归档)
			const notFoundRes = await page.goto(`${origin}/nonexistent-route-r15`, { waitUntil: 'networkidle' })
			await page.waitForTimeout(150)
			const notFoundHomeCount = await page.getByRole('button', { name: '返回主页' }).or(page.getByRole('link', { name: '返回主页' })).count()
			const notFoundArchiveCount = await page.getByRole('button', { name: '浏览归档' }).or(page.getByRole('link', { name: '浏览归档' })).count()
			if (notFoundRes?.status() !== 404 || notFoundHomeCount < 1 || notFoundArchiveCount < 1) {
				failures.push(`404 recovery check failed: status=${notFoundRes?.status()} home=${notFoundHomeCount} archive=${notFoundArchiveCount}`)
			}
			else {
				await page.getByRole('button', { name: '返回主页' }).or(page.getByRole('link', { name: '返回主页' })).first().click()
				await page.waitForURL(`${origin}/`, { timeout: 8000 })
			}

			await context.close()
		}

		// 5. Widescreen BlogAside drawer focus & Escape restoration (1024x800)
		{
			const context = await browser.newContext({ viewport: { width: 1024, height: 800 }, reducedMotion: 'reduce' })
			await attachOfflineRoutes(context, origin)
			const page = await context.newPage()
			await page.goto(`${origin}/2026/10004-weixin-hermes-bot`, { waitUntil: 'networkidle' })
			const asideBtn = page.locator('#blog-panel button.toggle-aside')
			const controls = await asideBtn.getAttribute('aria-controls')
			await asideBtn.focus()
			await asideBtn.click()
			await page.waitForTimeout(150)
			const openState = await page.evaluate(() => ({
				show: document.querySelector('#blog-aside')?.classList.contains('show'),
				focused: document.activeElement?.id === 'blog-aside' || document.querySelector('#blog-aside')?.contains(document.activeElement),
				expanded: document.querySelector('#blog-panel button.toggle-aside')?.getAttribute('aria-expanded'),
			}))
			await page.keyboard.press('Escape')
			await page.waitForTimeout(150)
			const closeState = await page.evaluate(() => ({
				show: document.querySelector('#blog-aside')?.classList.contains('show'),
				restored: document.activeElement?.classList.contains('toggle-aside'),
			}))
			if (controls !== 'blog-aside' || !openState.show || !openState.focused || openState.expanded !== 'true' || closeState.show || !closeState.restored)
				failures.push(`Widescreen BlogAside drawer failed: controls=${controls} open=${JSON.stringify(openState)} close=${JSON.stringify(closeState)}`)
			await context.close()
		}
	}
	finally {
		await browser.close()
		server.close()
	}

	if (failures.length > 0) {
		console.error(`verify:runtime failed with ${failures.length} error(s):`)
		for (const item of failures)
			console.error(`  - ${item}`)
		process.exit(1)
	}
	console.info(`verify:runtime passed (${publicDir}, ${routes.length} routes x desktop/mobile + a11y/search/print/SPA)`)
}

main().catch((err) => {
	console.error(err)
	process.exit(1)
})
