import { afterEach, describe, expect, it, vi } from 'vitest'

const connectMock = vi.fn()

vi.mock('cloudflare:sockets', () => ({
	connect: connectMock,
}))

const { default: worker } = await import('../../worker/index')
const { contentSecurityPolicyReportOnly, cspReportPath } = await import('../../worker/csp')
const { isSafeProbeHostname, runD1Batch, safeTokenEqual } = await import('../../worker/probes')
const { probeServers } = await import('../../shared/server-probes')

const siteOrigin = 'https://blog.sakimu.com'
const pagesOrigin = 'https://blog-v3-ac6.pages.dev'
const validToken = 't'.repeat(40)
const fullEtagPattern = /^W\/"probes-full-[0-9a-f]{8}"$/
const liteEtagPattern = /^W\/"probes-lite-[0-9a-f]{8}"$/

const expectedSecurityHeaders: Record<string, string> = {
	'Strict-Transport-Security': 'max-age=31536000',
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'X-Frame-Options': 'DENY',
	'Permissions-Policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
	'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
	'X-Permitted-Cross-Domain-Policies': 'none',
}

function expectAllSecurityHeaders(response: Response) {
	for (const [name, value] of Object.entries(expectedSecurityHeaders))
		expect(response.headers.get(name), `header ${name}`).toBe(value)
}

function createValidHeartbeatBody(overrides: Record<string, unknown> = {}) {
	return JSON.stringify({
		cpuPercent: 18.5,
		memoryUsedBytes: 1_073_741_824,
		memoryTotalBytes: 4_294_967_296,
		diskUsedBytes: 10_737_418_240,
		diskTotalBytes: 42_949_672_960,
		load1: 0.42,
		uptimeSeconds: 86_400,
		...overrides,
	})
}

afterEach(() => {
	vi.restoreAllMocks()
	connectMock.mockReset()
})

describe('worker.fetch edge proxy contract', () => {
	it('decorates HTML responses with all 7 security headers + Report-Only CSP and strips sensitive request headers', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response('<!doctype html><html><body>ok</body></html>', {
				status: 200,
				headers: { 'Content-Type': 'text/html; charset=utf-8' },
			}),
		)

		const res = await worker.fetch(new Request(`${siteOrigin}/2026/10001-hello-world?ref=nav`, {
			headers: {
				'Accept': 'text/html',
				'If-None-Match': '"v1"',
				'Cookie': 'session=topsecret',
				'Authorization': 'Bearer should-not-forward',
			},
		}), { DB: {} as D1Database, PAGES_ORIGIN: pagesOrigin })

		expect(res.status).toBe(200)
		expectAllSecurityHeaders(res)
		expect(res.headers.get('Content-Security-Policy-Report-Only')).toBe(contentSecurityPolicyReportOnly)
		expect(res.headers.has('Content-Security-Policy')).toBe(false)
		expect(res.headers.has('X-Robots-Tag')).toBe(false)

		const [originReq, init] = fetchSpy.mock.calls[0]!
		expect(originReq).toBeInstanceOf(Request)
		const req = originReq as Request
		expect(req.url).toBe(`${pagesOrigin}/2026/10001-hello-world?ref=nav`)
		expect(req.redirect).toBe('manual')
		expect(req.headers.get('Accept-Encoding')).toBe('identity')
		expect(req.headers.get('User-Agent')).toBe('blog-v3-edge/1.0')
		expect(req.headers.get('If-None-Match')).toBe('"v1"')
		expect(req.headers.get('Cookie')).toBeNull()
		expect(req.headers.get('Authorization')).toBeNull()
		expect((init as { cf?: unknown })?.cf).toBeUndefined()
	})

	it('caches immutable assets and feeds at edge without attaching CSP-Report-Only', async () => {
		const paths = [
			['/_nuxt/style.abc.css', 'text/css; charset=utf-8'],
			['/fonts/InterVariable-latin.woff2', 'font/woff2'],
			['/assets/bg/yuki-1280.webp', 'image/webp'],
			['/atom.xml', 'application/atom+xml; charset=utf-8'],
			['/sitemap.xml', 'application/xml; charset=utf-8'],
			['/zhilu.opml', 'text/x-opml; charset=utf-8'],
			['/llms.txt', 'text/plain; charset=utf-8'],
			['/robots.txt', 'text/plain; charset=utf-8'],
			['/api/search.json', 'application/json; charset=utf-8'],
		] as const

		for (const [pathname, contentType] of paths) {
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
				new Response('payload', { status: 200, headers: { 'Content-Type': contentType } }),
			)
			const res = await worker.fetch(new Request(`${siteOrigin}${pathname}`), {
				DB: {} as D1Database,
				PAGES_ORIGIN: pagesOrigin,
			})
			expect(res.status).toBe(200)
			expectAllSecurityHeaders(res)
			expect(res.headers.has('Content-Security-Policy-Report-Only')).toBe(false)
			if (pathname.startsWith('/api/'))
				expect(res.headers.get('X-Robots-Tag'), pathname).toBe('noindex, nofollow')
			else
				expect(res.headers.has('X-Robots-Tag'), pathname).toBe(false)
			const init = fetchSpy.mock.calls[0]![1] as { cf?: { cacheEverything?: boolean } }
			expect(init?.cf?.cacheEverything, pathname).toBe(true)
			fetchSpy.mockRestore()
		}
	})

	it('bypasses origin cache for /servers and /servers/', async () => {
		for (const pathname of ['/servers', '/servers/']) {
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
				new Response('<html>servers</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
			)
			const res = await worker.fetch(new Request(`${siteOrigin}${pathname}`), {
				DB: {} as D1Database,
				PAGES_ORIGIN: pagesOrigin,
			})
			expect(res.status).toBe(200)
			expect((fetchSpy.mock.calls[0]![1] as RequestInit).cache).toBe('no-store')
			fetchSpy.mockRestore()
		}
	})

	it('rewrites Pages-origin redirects to the public site origin while preserving external redirects', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response(null, { status: 308, headers: { Location: `${pagesOrigin}/archive?sort=date` } }),
		)
		const internalRedir = await worker.fetch(new Request(`${siteOrigin}/archive/`), {
			DB: {} as D1Database,
			PAGES_ORIGIN: pagesOrigin,
		})
		expect(internalRedir.status).toBe(308)
		expect(internalRedir.headers.get('Location')).toBe(`${siteOrigin}/archive?sort=date`)
		expect(internalRedir.headers.has('X-Robots-Tag')).toBe(false)
		expectAllSecurityHeaders(internalRedir)

		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response(null, { status: 302, headers: { Location: 'https://github.com/Sakimu99' } }),
		)
		const extRedir = await worker.fetch(new Request(`${siteOrigin}/go`), {
			DB: {} as D1Database,
			PAGES_ORIGIN: pagesOrigin,
		})
		expect(extRedir.headers.get('Location')).toBe('https://github.com/Sakimu99')
	})

	it('applies noindex on >=400, forces no-store on >=500/timeouts/errors, and enforces 405 Allow', async () => {
		const env = { DB: {} as D1Database, PAGES_ORIGIN: pagesOrigin }

		// Upstream 404 HTML
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response('<h1>404</h1>', { status: 404, headers: { 'Content-Type': 'text/html' } }),
		)
		const res404 = await worker.fetch(new Request(`${siteOrigin}/missing`), env)
		expect(res404.status).toBe(404)
		expect(res404.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expect(res404.headers.get('Content-Security-Policy-Report-Only')).toBe(contentSecurityPolicyReportOnly)
		expectAllSecurityHeaders(res404)

		// Upstream 500 overrides upstream Cache-Control
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response('boom', { status: 500, headers: { 'Cache-Control': 'public, max-age=3600' } }),
		)
		const res500 = await worker.fetch(new Request(`${siteOrigin}/broken`), env)
		expect(res500.status).toBe(500)
		expect(res500.headers.get('Cache-Control')).toBe('no-store')
		expect(res500.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expectAllSecurityHeaders(res500)

		// /preview, /preview/*, and /404.html always carry X-Robots-Tag: noindex, nofollow
		for (const noIndexPath of ['/preview', '/preview/draft', '/404.html']) {
			vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
				new Response('<html>noindex</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
			)
			const noIndexRes = await worker.fetch(new Request(`${siteOrigin}${noIndexPath}`), env)
			expect(noIndexRes.status, noIndexPath).toBe(200)
			expect(noIndexRes.headers.get('X-Robots-Tag'), noIndexPath).toBe('noindex, nofollow')
		}

		// Disallowed methods
		for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
			const res405 = await worker.fetch(new Request(`${siteOrigin}/`, { method }), env)
			expect(res405.status, method).toBe(405)
			expect(res405.headers.get('Allow')).toBe('GET, HEAD')
			expect(res405.headers.get('Cache-Control')).toBe('no-store')
			expect(res405.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
			expectAllSecurityHeaders(res405)
		}

		// Timeout -> 504, network error -> 502
		const abortErr = new Error('aborted')
		abortErr.name = 'AbortError'
		vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr)
		const res504 = await worker.fetch(new Request(`${siteOrigin}/`), env)
		expect(res504.status).toBe(504)
		expect(res504.headers.get('Cache-Control')).toBe('no-store')
		expect(res504.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expectAllSecurityHeaders(res504)

		vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('socket closed'))
		const res502 = await worker.fetch(new Request(`${siteOrigin}/`), env)
		expect(res502.status).toBe(502)
		expect(res502.headers.get('Cache-Control')).toBe('no-store')
		expect(res502.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expectAllSecurityHeaders(res502)
	})
})

describe('worker.fetch /api/csp-report contract', () => {
	it('routes CSP reports end-to-end with scrubbing, size cap, and method guard', async () => {
		const env = { DB: {} as D1Database }
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

		const res204 = await worker.fetch(new Request(`${siteOrigin}${cspReportPath}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/reports+json' },
			body: JSON.stringify([
				{ type: 'csp-violation', body: { effectiveDirective: 'script-src', blockedURL: 'chrome-extension://noise/a.js', documentURL: `${siteOrigin}/` } },
				{ type: 'csp-violation', body: { effectiveDirective: 'img-src', blockedURL: 'https://bad.example/p.png?secret=1#h', documentURL: `${siteOrigin}/archive?q=1` } },
			]),
		}), env)
		expect(res204.status).toBe(204)
		expect(await res204.text()).toBe('')
		expect(res204.headers.get('Cache-Control')).toBe('no-store')
		expect(res204.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expect(res204.headers.has('Access-Control-Allow-Origin')).toBe(false)
		expectAllSecurityHeaders(res204)
		expect(warn).toHaveBeenCalledTimes(1)
		expect(JSON.parse(warn.mock.calls[0]![0] as string)).toEqual({
			event: 'csp-violation',
			directive: 'img-src',
			blocked: 'https://bad.example/p.png',
			document: `${siteOrigin}/archive`,
			source: '',
			disposition: 'report',
		})

		const res415 = await worker.fetch(new Request(`${siteOrigin}${cspReportPath}`, {
			method: 'POST',
			headers: { 'Content-Type': 'text/plain' },
			body: '{"csp-report":{}}',
		}), env)
		expect(res415.status).toBe(415)
		expect(res415.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expectAllSecurityHeaders(res415)

		const res413 = await worker.fetch(new Request(`${siteOrigin}${cspReportPath}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/csp-report' },
			body: 'a'.repeat(8193),
		}), env)
		expect(res413.status).toBe(413)
		expect(res413.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expectAllSecurityHeaders(res413)

		for (const method of ['GET', 'OPTIONS']) {
			const res405 = await worker.fetch(new Request(`${siteOrigin}${cspReportPath}`, { method }), env)
			expect(res405.status, method).toBe(405)
			expect(res405.headers.get('Allow')).toBe('POST')
			expect(res405.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
			expect(res405.headers.has('Access-Control-Allow-Origin')).toBe(false)
			expectAllSecurityHeaders(res405)
		}
	})
})

describe('worker.fetch /api/probes contract', () => {
	it('serves full and lite dashboards in 1 D1 batch, supports 304 ETag revalidation, HEAD liveness, and 503 fallback', async () => {
		const now = Date.now()
		const batchSpy = vi.fn(async (stmts: Array<{ sql: string, args: unknown[] }>) => {
			return stmts.map((stmt) => {
				if (stmt.args[0] === 'us-a' && stmt.sql.includes('probe_metrics')) {
					return {
						results: [{
							recorded_at: now - 5_000,
							cpu_percent: 33.3,
							memory_used_bytes: 2048,
							memory_total_bytes: 4096,
							disk_used_bytes: 1024,
							disk_total_bytes: 4096,
							load_1: 1.25,
							uptime_seconds: 9000,
						}],
					}
				}
				if (stmt.args[0] === 'us-a' && stmt.sql.includes('probe_network'))
					return { results: [{ recorded_at: now - 4_000, reachable: 1, latency_ms: 42.5 }] }
				return { results: [] }
			})
		})
		const firstSpy = vi.fn().mockResolvedValue({ 1: 1 })
		const fakeDb = {
			prepare(sql: string) {
				return {
					first: firstSpy,
					bind(...args: unknown[]) {
						return { sql, args }
					},
				}
			},
			batch: batchSpy,
		} as unknown as D1Database

		// Full dashboard: 4 statements per server
		const fullRes = await worker.fetch(new Request(`${siteOrigin}/api/probes`), { DB: fakeDb })
		expect(fullRes.status).toBe(200)
		expectAllSecurityHeaders(fullRes)
		expect(fullRes.headers.get('Cache-Control')).toBe('private, no-cache')
		expect(fullRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expect(fullRes.headers.has('Access-Control-Allow-Origin')).toBe(false)
		const fullEtag = fullRes.headers.get('ETag')!
		expect(fullEtag).toMatch(fullEtagPattern)
		expect(batchSpy).toHaveBeenCalledTimes(1)
		expect(batchSpy.mock.calls[0]![0]).toHaveLength(probeServers.length * 4)

		const body = await fullRes.json() as {
			historyHours: number
			servers: Array<{ id: string, online: boolean | null, latencyMs: number | null, metrics: { memoryPercent: number, diskPercent: number } | null }>
		}
		expect(body.historyHours).toBe(24)
		const usA = body.servers.find(s => s.id === 'us-a')
		expect(usA?.online).toBe(true)
		expect(usA?.latencyMs).toBe(42.5)
		expect(usA?.metrics?.memoryPercent).toBe(50)
		expect(usA?.metrics?.diskPercent).toBe(25)

		// Conditional 304
		const res304 = await worker.fetch(new Request(`${siteOrigin}/api/probes`, {
			headers: { 'If-None-Match': fullEtag },
		}), { DB: fakeDb })
		expect(res304.status).toBe(304)
		expect(await res304.text()).toBe('')
		expect(res304.headers.get('ETag')).toBe(fullEtag)
		expect(res304.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expectAllSecurityHeaders(res304)

		// Lite dashboard (?history=0): 2 statements per server
		const liteRes = await worker.fetch(new Request(`${siteOrigin}/api/probes?history=0`), { DB: fakeDb })
		expect(liteRes.status).toBe(200)
		expect(liteRes.headers.get('ETag')).toMatch(liteEtagPattern)
		expect(batchSpy.mock.calls[2]![0]).toHaveLength(probeServers.length * 2)

		// HEAD liveness
		const headRes = await worker.fetch(new Request(`${siteOrigin}/api/probes`, { method: 'HEAD' }), { DB: fakeDb })
		expect(headRes.status).toBe(200)
		expect(await headRes.text()).toBe('')
		expect(headRes.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
		expect(headRes.headers.get('Cache-Control')).toBe('no-store')
		expect(headRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expectAllSecurityHeaders(headRes)
		expect(firstSpy).toHaveBeenCalledTimes(1)

		// Wrong method on /api/probes (including OPTIONS -> 405, zero wildcard CORS)
		for (const method of ['POST', 'OPTIONS']) {
			const res405 = await worker.fetch(new Request(`${siteOrigin}/api/probes`, { method }), { DB: fakeDb })
			expect(res405.status, method).toBe(405)
			expect(res405.headers.get('Allow')).toBe('GET, HEAD')
			expect(res405.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
			expect(res405.headers.has('Access-Control-Allow-Origin')).toBe(false)
			expectAllSecurityHeaders(res405)
		}

		// D1 error -> 503 with redacted & control-char-scrubbed error message in log
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
		const brokenDb = {
			prepare: () => ({ bind: () => ({}) }),
			batch: vi.fn().mockRejectedValueOnce(new Error('d1 offline\r\nforged=1')),
		} as unknown as D1Database
		const errRes = await worker.fetch(new Request(`${siteOrigin}/api/probes`), { DB: brokenDb })
		expect(errRes.status).toBe(503)
		expect(errRes.headers.get('Cache-Control')).toBe('no-store')
		expect(errRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expectAllSecurityHeaders(errRes)
		expect(errSpy).toHaveBeenCalledWith('Probe dashboard query failed:', 'd1 offline forged=1')
	})

	it('enforces full heartbeat validation matrix and accepts valid metrics with 202', async () => {
		const inserted: Array<{ sql: string, args: unknown[] }> = []
		const fakeDb = {
			prepare(sql: string) {
				return {
					bind(...args: unknown[]) {
						return {
							async run() {
								inserted.push({ sql, args })
								return { success: true }
							},
						}
					},
				}
			},
		} as unknown as D1Database

		const env = {
			DB: fakeDb,
			PROBE_TOKENS_JSON: JSON.stringify({ 'us-a': validToken, 'us-b': 'too-short' }),
		}

		// Unknown probe subpath & unknown server ID (404 regardless of method/content-type)
		expect((await worker.fetch(new Request(`${siteOrigin}/api/probes/other`), env)).status).toBe(404)
		expect((await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/unknown-node`), env)).status).toBe(404)
		expect((await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/unknown-node`, { method: 'POST' }), env)).status).toBe(404)

		// Method & Content-Type checks on valid server (including OPTIONS -> 405, zero wildcard CORS)
		for (const method of ['GET', 'OPTIONS']) {
			const res405 = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, { method }), env)
			expect(res405.status, method).toBe(405)
			expect(res405.headers.get('Allow')).toBe('POST')
			expect(res405.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
			expect(res405.headers.has('Access-Control-Allow-Origin')).toBe(false)
		}

		const badCt = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
			method: 'POST',
			headers: { 'Content-Type': 'text/plain' },
			body: createValidHeartbeatBody(),
		}), env)
		expect(badCt.status).toBe(415)

		// Unconfigured / short token -> 503
		const shortTok = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-b`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer too-short' },
			body: createValidHeartbeatBody(),
		}), env)
		expect(shortTok.status).toBe(503)

		// Unauthorized token -> 401 with WWW-Authenticate
		const badTok = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${'x'.repeat(40)}` },
			body: createValidHeartbeatBody(),
		}), env)
		expect(badTok.status).toBe(401)
		expect(badTok.headers.get('WWW-Authenticate')).toBe('Bearer realm="probes"')

		// Oversized bearer token (>256B) -> 401 without DoS
		const hugeTok = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${'x'.repeat(1024)}` },
			body: createValidHeartbeatBody(),
		}), env)
		expect(hugeTok.status).toBe(401)

		// Oversized payload (> 2048B) -> 413 (both buffered and chunked stream without Content-Length)
		const tooLarge = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${validToken}` },
			body: ' '.repeat(2050),
		}), env)
		expect(tooLarge.status).toBe(413)

		const chunkedStream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array(1200).fill(32))
				controller.enqueue(new Uint8Array(1200).fill(32))
				controller.close()
			},
		})
		const chunkedTooLarge = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${validToken}` },
			body: chunkedStream,
			duplex: 'half',
		} as RequestInit), env)
		expect(chunkedTooLarge.status).toBe(413)
		expect(chunkedTooLarge.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')

		// Invalid bounds (cpuPercent > 100, memoryUsedBytes > memoryTotalBytes) -> 400
		const badCpu = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${validToken}` },
			body: createValidHeartbeatBody({ cpuPercent: 101 }),
		}), env)
		expect(badCpu.status).toBe(400)

		const badMem = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${validToken}` },
			body: createValidHeartbeatBody({ memoryUsedBytes: 5_000_000_000, memoryTotalBytes: 4_000_000_000 }),
		}), env)
		expect(badMem.status).toBe(400)

		// Valid payload -> 202 + D1 INSERT
		const ok = await worker.fetch(new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json; charset=utf-8',
				'Authorization': `Bearer ${validToken}`,
			},
			body: createValidHeartbeatBody(),
		}), env)
		expect(ok.status).toBe(202)
		expect(await ok.json()).toEqual({ accepted: true })
		expect(ok.headers.get('Cache-Control')).toBe('no-store')
		expect(ok.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expect(ok.headers.has('Access-Control-Allow-Origin')).toBe(false)
		expectAllSecurityHeaders(ok)
		expect(inserted).toHaveLength(1)
		expect(inserted[0]!.sql).toContain('INSERT INTO probe_metrics')
		expect(inserted[0]!.args[0]).toBe('us-a')
		expect(inserted[0]!.args[2]).toBe(18.5)
	})
	it('verifies constant-time token equality and strict public probe hostname validation', async () => {
		expect(await safeTokenEqual(validToken, validToken)).toBe(true)
		expect(await safeTokenEqual(`${'t'.repeat(39)}x`, validToken)).toBe(false)
		expect(await safeTokenEqual('short', validToken)).toBe(false)
		expect(await safeTokenEqual('', validToken)).toBe(false)
		expect(await safeTokenEqual('a'.repeat(257), 'a'.repeat(257))).toBe(false)

		for (const okHost of ['ok.example.com', 'Server-US.example.com', '1.1.1.1', '8.8.4.4'])
			expect(isSafeProbeHostname(okHost), okHost).toBe(true)

		for (const badHost of [
			'',
			' ok.example.com ',
			'localhost',
			'sub.localhost',
			'printer.local',
			'metadata.internal',
			'127.0.0.1',
			'0.0.0.0',
			'169.254.169.254',
			'10.0.0.1',
			'172.16.0.1',
			'192.168.1.1',
			'100.64.0.1',
			'999.1.1.1',
			'bad host/name',
			'a..b.com',
			'singlelabel',
			'bad\nhost.com',
		])
			expect(isSafeProbeHostname(badHost), badHost).toBe(false)
	})
})

describe('worker.scheduled cron contract', () => {
	it('chunks large D1 batches safely via runD1Batch', async () => {
		const chunkSizes: number[] = []
		const fakeDb = {
			batch: vi.fn(async (stmts: unknown[]) => {
				chunkSizes.push(stmts.length)
				return stmts.map(() => ({ success: true, results: [] }))
			}),
		} as unknown as D1Database

		const statements = Array.from({ length: 120 }, (_, i) => ({ id: i }) as unknown as D1PreparedStatement)
		const results = await runD1Batch(fakeDb, statements, 50)
		expect(chunkSizes).toEqual([50, 50, 20])
		expect(results).toHaveLength(120)
		expect(await runD1Batch(fakeDb, [])).toEqual([])
	})

	it('dispatches cleanup cron in 1 D1 batch and isolates D1 errors cleanly', async () => {
		const deletes: Array<{ sql: string, cutoff: number }> = []
		const batchSpy = vi.fn(async (stmts: Array<{ sql: string, cutoff: number }>) => {
			deletes.push(...stmts)
			return stmts.map(() => ({ success: true }))
		})
		const fakeDb = {
			prepare(sql: string) {
				return {
					bind(cutoff: number) {
						return { sql, cutoff }
					},
				}
			},
			batch: batchSpy,
		} as unknown as D1Database

		const pending: Promise<unknown>[] = []
		const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) } as unknown as ExecutionContext
		await worker.scheduled({ cron: '17 2 * * *' } as ScheduledController, { DB: fakeDb }, ctx)
		await Promise.all(pending)

		expect(batchSpy).toHaveBeenCalledTimes(1)
		expect(deletes.map(d => d.sql).sort()).toEqual([
			'DELETE FROM probe_metrics WHERE recorded_at < ?',
			'DELETE FROM probe_network WHERE recorded_at < ?',
		])
		const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000
		const approxCutoff = Date.now() - thirtyDaysMs
		for (const del of deletes)
			expect(Math.abs(del.cutoff - approxCutoff)).toBeLessThan(5000)

		// D1 error during cleanup logs cleanly without throwing unhandled rejection
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
		const brokenDb = {
			prepare: (sql: string) => ({ bind: (cutoff: number) => ({ sql, cutoff }) }),
			batch: vi.fn().mockRejectedValueOnce(new Error('d1 busy')),
		} as unknown as D1Database
		const pendingErr: Promise<unknown>[] = []
		await worker.scheduled(
			{ cron: '17 2 * * *' } as ScheduledController,
			{ DB: brokenDb },
			{ waitUntil: (p: Promise<unknown>) => pendingErr.push(p) } as unknown as ExecutionContext,
		)
		await expect(Promise.all(pendingErr)).resolves.toBeDefined()
		expect(errSpy).toHaveBeenCalledTimes(1)
	})

	it('dispatches network probe cron in 1 D1 batch, filters invalid targets, and records reachable/unreachable results', async () => {
		const inserts: Array<{ serverId: string, reachable: number, latencyMs: number | null }> = []
		const closeOk = vi.fn().mockResolvedValue(undefined)
		const closeFail = vi.fn().mockResolvedValue(undefined)

		connectMock.mockImplementation(({ hostname }: { hostname: string }) => {
			if (hostname === 'ok.example.com')
				return { opened: Promise.resolve(), close: closeOk }
			return { opened: Promise.reject(new Error('ECONNREFUSED')), close: closeFail }
		})

		const batchSpy = vi.fn(async (stmts: Array<{ serverId: string, reachable: number, latencyMs: number | null }>) => {
			inserts.push(...stmts)
			return stmts.map(() => ({ success: true }))
		})
		const fakeDb = {
			prepare(_sql: string) {
				return {
					bind(serverId: string, _at: number, reachable: number, latencyMs: number | null) {
						return { serverId, reachable, latencyMs }
					},
				}
			},
			batch: batchSpy,
		} as unknown as D1Database

		const pending: Promise<unknown>[] = []
		const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) } as unknown as ExecutionContext
		await worker.scheduled(
			{ cron: '*/1 * * * *' } as ScheduledController,
			{
				DB: fakeDb,
				PROBE_TARGETS_JSON: JSON.stringify({
					'us-a': { hostname: 'ok.example.com', port: 443 },
					'oracle-sg-a1': { hostname: 'down.example.com', port: 443 },
					'us-b': { hostname: 'bad host/name', port: 443 },
					'aliyun-cn': { hostname: 'badport.example.com', port: 99999 },
					'tencent-cn-a': { hostname: '169.254.169.254', port: 80 },
					'tencent-cn-b': { hostname: '127.0.0.1', port: 22 },
				}),
			},
			ctx,
		)
		await Promise.all(pending)

		expect(connectMock).toHaveBeenCalledTimes(2)
		expect(closeOk).toHaveBeenCalledTimes(1)
		expect(closeFail).toHaveBeenCalledTimes(1)
		expect(batchSpy).toHaveBeenCalledTimes(1)
		const usA = inserts.find(r => r.serverId === 'us-a')
		const sgA = inserts.find(r => r.serverId === 'oracle-sg-a1')
		expect(usA?.reachable).toBe(1)
		expect(typeof usA?.latencyMs).toBe('number')
		expect(sgA).toEqual({ serverId: 'oracle-sg-a1', reachable: 0, latencyMs: null })
		expect(inserts).toHaveLength(2)
	})
})
