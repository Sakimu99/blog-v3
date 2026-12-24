import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('cloudflare:sockets', () => ({
	connect: vi.fn(),
}))

const {
	default: worker,
	createOriginRequest,
	createSecureResponse,
	getOriginFetchInit,
	rewriteOriginLocation,
} = await import('../../worker/index')

const { etagMatches, handleProbeApi } = await import('../../worker/probes')

const pagesOrigin = 'https://blog-v3-ac6.pages.dev'
const siteOrigin = 'https://blog.sakimu.com'

afterEach(() => {
	vi.restoreAllMocks()
})

describe('worker origin proxy & caching', () => {
	it('forwards conditional/range headers and strips unrelated headers', () => {
		const req = new Request(`${siteOrigin}/assets/bg/yuki-1280.webp?v=1`, {
			headers: {
				'If-None-Match': '"etag-123"',
				'If-Modified-Since': 'Sat, 19 Dec 2026 00:00:00 GMT',
				'Range': 'bytes=0-1023',
				'If-Range': '"etag-123"',
				'Cookie': 'session=secret',
				'Authorization': 'Bearer leaked',
			},
		})
		const originReq = createOriginRequest(req, pagesOrigin)
		expect(originReq.url).toBe(`${pagesOrigin}/assets/bg/yuki-1280.webp?v=1`)
		expect(originReq.redirect).toBe('manual')
		expect(originReq.headers.get('If-None-Match')).toBe('"etag-123"')
		expect(originReq.headers.get('If-Modified-Since')).toBe('Sat, 19 Dec 2026 00:00:00 GMT')
		expect(originReq.headers.get('Range')).toBe('bytes=0-1023')
		expect(originReq.headers.get('If-Range')).toBe('"etag-123"')
		expect(originReq.headers.get('Cookie')).toBeNull()
		expect(originReq.headers.get('Authorization')).toBeNull()
		expect(originReq.headers.get('Accept-Language')).toBeNull()

		// Oversized forwarded headers (>512B) are dropped instead of relayed to origin
		const oversizedReq = new Request(`${siteOrigin}/`, {
			headers: {
				'Accept': 'text/html',
				'Accept-Language': 'zh-CN'.repeat(200),
				'If-None-Match': `"${'a'.repeat(600)}"`,
			},
		})
		const boundedOriginReq = createOriginRequest(oversizedReq, pagesOrigin)
		expect(boundedOriginReq.headers.get('Accept')).toBe('text/html')
		expect(boundedOriginReq.headers.get('Accept-Language')).toBeNull()
		expect(boundedOriginReq.headers.get('If-None-Match')).toBeNull()
	})

	it('rewrites Pages-origin redirect Location back to the public blog origin', () => {
		expect(rewriteOriginLocation('https://blog-v3-ac6.pages.dev/archive', siteOrigin, pagesOrigin))
			.toBe('https://blog.sakimu.com/archive')
		expect(rewriteOriginLocation('https://blog-v3-ac6.pages.dev', siteOrigin, pagesOrigin))
			.toBe('https://blog.sakimu.com/')
		expect(rewriteOriginLocation('https://blog-v3-ac6.pages.dev?page=2', siteOrigin, pagesOrigin))
			.toBe('https://blog.sakimu.com?page=2')
		expect(rewriteOriginLocation('https://github.com/Sakimu99', siteOrigin, pagesOrigin))
			.toBe('https://github.com/Sakimu99')
		expect(rewriteOriginLocation('/relative', siteOrigin, pagesOrigin))
			.toBe('/relative')
	})

	it('preserves 304/ETag/Cache-Control and only applies CSP to HTML responses', () => {
		const notMod = createSecureResponse(new Response(null, {
			status: 304,
			headers: {
				'ETag': '"abc"',
				'Cache-Control': 'public, max-age=0, must-revalidate',
			},
		}), siteOrigin, pagesOrigin)
		expect(notMod.status).toBe(304)
		expect(notMod.headers.get('ETag')).toBe('"abc"')
		expect(notMod.headers.get('Strict-Transport-Security')).toBe('max-age=31536000')
		expect(notMod.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin-allow-popups')
		expect(notMod.headers.get('X-Permitted-Cross-Domain-Policies')).toBe('none')
		expect(notMod.headers.has('Content-Security-Policy-Report-Only')).toBe(false)

		const redir = createSecureResponse(new Response(null, {
			status: 308,
			headers: { Location: `${pagesOrigin}/2026/post` },
		}), siteOrigin, pagesOrigin)
		expect(redir.headers.get('Location')).toBe(`${siteOrigin}/2026/post`)
		expect(redir.headers.has('X-Robots-Tag')).toBe(false)

		const notFound = createSecureResponse(new Response('not found', {
			status: 404,
			headers: { 'Content-Type': 'text/html; charset=utf-8' },
		}), siteOrigin, pagesOrigin)
		expect(notFound.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expect(notFound.headers.get('X-Frame-Options')).toBe('DENY')

		const upstreamErr = createSecureResponse(new Response('oops', {
			status: 502,
			headers: { 'Cache-Control': 'public, max-age=60' },
		}), siteOrigin, pagesOrigin)
		expect(upstreamErr.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expect(upstreamErr.headers.get('Cache-Control')).toBe('no-store')
	})

	it('applies edge caching to immutable static prefixes and no-store to /servers', () => {
		const signal = AbortSignal.timeout(5000)
		expect((getOriginFetchInit('/_nuxt/app.js', signal) as { cf?: { cacheEverything?: boolean } }).cf?.cacheEverything).toBe(true)
		expect((getOriginFetchInit('/fonts/InterVariable-latin.woff2', signal) as { cf?: { cacheEverything?: boolean } }).cf?.cacheEverything).toBe(true)
		expect((getOriginFetchInit('/assets/bg/yuki-1280.webp', signal) as { cf?: { cacheEverything?: boolean } }).cf?.cacheEverything).toBe(true)
		expect((getOriginFetchInit('/atom.xml', signal) as { cf?: { cacheEverything?: boolean } }).cf?.cacheEverything).toBe(true)
		expect((getOriginFetchInit('/feed.json', signal) as { cf?: { cacheEverything?: boolean } }).cf?.cacheEverything).toBe(true)
		expect((getOriginFetchInit('/search-index.json', signal) as { cf?: { cacheEverything?: boolean } }).cf?.cacheEverything).toBe(true)
		expect((getOriginFetchInit('/sitemap.xml', signal) as { cf?: { cacheEverything?: boolean } }).cf?.cacheEverything).toBe(true)
		const cmdIndexRes = createSecureResponse(new Response('[]', {
			status: 200,
			headers: { 'Content-Type': 'application/json; charset=utf-8' },
		}), siteOrigin, pagesOrigin, '/search-index.json')
		expect(cmdIndexRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expect(getOriginFetchInit('/servers', signal).cache).toBe('no-store')
		expect(getOriginFetchInit('/servers', signal).redirect).toBe('manual')
		expect(getOriginFetchInit('/', signal).cache).toBeUndefined()
		expect(getOriginFetchInit('/', signal).redirect).toBe('manual')
	})

	it('returns 400 on malformed percent-encoding, 405 with Allow header, 504 on upstream timeout, and 502 on network error', async () => {
		const env = { DB: {} as D1Database, PAGES_ORIGIN: pagesOrigin }

		for (const badPath of ['/%zz', '/archive/%E0%A4%A', '/%00']) {
			const res400 = await worker.fetch(new Request(`${siteOrigin}${badPath}`), env)
			expect(res400.status, badPath).toBe(400)
			expect(res400.headers.get('Cache-Control')).toBe('no-store')
			expect(res400.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
			expect(res400.headers.get('X-Permitted-Cross-Domain-Policies')).toBe('none')
		}

		for (const method of ['DELETE', 'OPTIONS']) {
			const res405 = await worker.fetch(new Request(`${siteOrigin}/`, { method }), env)
			expect(res405.status, method).toBe(405)
			expect(res405.headers.get('Allow')).toBe('GET, HEAD')
			expect(res405.headers.get('Cache-Control')).toBe('no-store')
			expect(res405.headers.get('X-Frame-Options')).toBe('DENY')
		}

		const resProbeOptions = await worker.fetch(new Request(`${siteOrigin}/api/probes`, { method: 'OPTIONS' }), env)
		expect(resProbeOptions.status).toBe(405)
		expect(resProbeOptions.headers.get('Allow')).toBe('GET, HEAD')

		const timeoutErr = new Error('timed out')
		timeoutErr.name = 'TimeoutError'
		vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(timeoutErr)
		const res504 = await worker.fetch(new Request(`${siteOrigin}/`), env)
		expect(res504.status).toBe(504)
		expect(res504.headers.get('Cache-Control')).toBe('no-store')

		vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('network down'))
		const res502 = await worker.fetch(new Request(`${siteOrigin}/`), env)
		expect(res502.status).toBe(502)
	})
})

describe('worker probe API hardening', () => {
	it('handles HEAD /api/probes with a single liveness query and JSON Content-Type', async () => {
		const queries: string[] = []
		const fakeDb = {
			prepare(sql: string) {
				queries.push(sql)
				return {
					first: vi.fn().mockResolvedValue({ 1: 1 }),
					bind: vi.fn().mockReturnThis(),
					all: vi.fn().mockResolvedValue({ results: [] }),
				}
			},
		} as unknown as D1Database

		const res = await handleProbeApi(new Request(`${siteOrigin}/api/probes`, { method: 'HEAD' }), { DB: fakeDb })
		expect(res.status).toBe(200)
		expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
		expect(res.headers.get('Cache-Control')).toBe('no-store')
		expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
		expect(queries).toEqual(['SELECT 1'])
	})

	it('rejects mismatched-length bearer tokens with 401 on heartbeat endpoint', async () => {
		const validToken = 'a'.repeat(40)
		const res = await handleProbeApi(
			new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'Authorization': 'Bearer short',
				},
				body: '{}',
			}),
			{
				DB: {} as D1Database,
				PROBE_TOKENS_JSON: JSON.stringify({ 'us-a': validToken }),
			},
		)
		expect(res.status).toBe(401)
		expect(res.headers.get('Cache-Control')).toBe('no-store')

		// Malformed/negative Content-Length is rejected upfront with 400
		for (const badCl of ['-5', 'abc', '12.5']) {
			const badClRes = await handleProbeApi(
				new Request(`${siteOrigin}/api/probes/heartbeat/us-a`, {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						'Authorization': `Bearer ${validToken}`,
						'Content-Length': badCl,
					},
					body: '{}',
				}),
				{
					DB: {} as D1Database,
					PROBE_TOKENS_JSON: JSON.stringify({ 'us-a': validToken }),
				},
			)
			expect(badClRes.status, badCl).toBe(400)
		}
	})

	it('batches GET /api/probes in 1 D1 roundtrip, reverses DESC history, and returns 304 on matching ETag', async () => {
		const now = Date.now()
		const metricRowNew = {
			recorded_at: now - 10_000,
			cpu_percent: 25,
			memory_used_bytes: 512,
			memory_total_bytes: 1024,
			disk_used_bytes: 2048,
			disk_total_bytes: 4096,
			load_1: 0.5,
			uptime_seconds: 1000,
		}
		const metricRowOld = { ...metricRowNew, recorded_at: now - 70_000, cpu_percent: 15 }
		const netRow = { recorded_at: now - 5_000, reachable: 1, latency_ms: 30 }

		const batchSpy = vi.fn(async (stmts: Array<{ sql: string, args: unknown[] }>) => {
			return stmts.map((stmt) => {
				if (stmt.args[0] !== 'us-a')
					return { results: [] }
				if (stmt.sql.includes('probe_metrics') && stmt.sql.includes('LIMIT 1500'))
					return { results: [metricRowNew, metricRowOld] }
				if (stmt.sql.includes('probe_metrics'))
					return { results: [metricRowNew] }
				if (stmt.sql.includes('probe_network'))
					return { results: [netRow] }
				return { results: [] }
			})
		})
		const fakeDb = {
			prepare(sql: string) {
				return {
					bind(...args: unknown[]) {
						return { sql, args }
					},
				}
			},
			batch: batchSpy,
		} as unknown as D1Database

		const res1 = await handleProbeApi(new Request(`${siteOrigin}/api/probes`), { DB: fakeDb })
		expect(res1.status).toBe(200)
		expect(batchSpy).toHaveBeenCalledTimes(1)
		expect(res1.headers.get('Cache-Control')).toBe('private, no-cache')
		const etag = res1.headers.get('ETag')
		expect(etag).toMatch(/^W\/"probes-full-[0-9a-f]{8}"$/)

		const payload = await res1.json() as { servers: Array<{ id: string, history: { metrics: Array<{ at: number }> } }> }
		const usA = payload.servers.find(s => s.id === 'us-a')
		// DESC LIMIT 1500 reversed -> chronological ascending (old before new)
		expect(usA?.history.metrics.map(m => m.at)).toEqual([metricRowOld.recorded_at, metricRowNew.recorded_at])

		// Second poll with matching If-None-Match -> 304 Not Modified (0 bytes)
		const res304 = await handleProbeApi(new Request(`${siteOrigin}/api/probes`, {
			headers: { 'If-None-Match': etag! },
		}), { DB: fakeDb })
		expect(res304.status).toBe(304)
		expect(await res304.text()).toBe('')
		expect(res304.headers.get('ETag')).toBe(etag)
		expect(res304.headers.get('Cache-Control')).toBe('private, no-cache')

		expect(etagMatches(`"other", ${etag}`, etag!)).toBe(true)
		expect(etagMatches('*', etag!)).toBe(true)
		expect(etagMatches('"other"', etag!)).toBe(false)
		expect(etagMatches(`"${'a'.repeat(520)}", ${etag}`, etag!)).toBe(false)
	})
})
