import { describe, expect, it, vi } from 'vitest'
import {
	applyContentSecurityPolicy,
	contentSecurityPolicyReportOnly,
	cspReportPath,
	handleCspReport,
	parseCspReports,
} from '../../worker/csp'

describe('csp policy', () => {
	it('is report-only with the hardening directives that need no inline allowances', () => {
		expect(contentSecurityPolicyReportOnly).toContain('object-src \'none\'')
		expect(contentSecurityPolicyReportOnly).toContain('base-uri \'self\'')
		expect(contentSecurityPolicyReportOnly).toContain('frame-ancestors \'none\'')
		expect(contentSecurityPolicyReportOnly).toContain(`report-uri ${cspReportPath}`)
		expect(contentSecurityPolicyReportOnly).toContain('https://giscus.app')
	})

	it('only decorates HTML responses and never overwrites an upstream policy', () => {
		const html = new Headers({ 'Content-Type': 'text/html; charset=utf-8' })
		applyContentSecurityPolicy(html)
		expect(html.get('Content-Security-Policy-Report-Only')).toBe(contentSecurityPolicyReportOnly)
		expect(html.has('Content-Security-Policy')).toBe(false)

		const css = new Headers({ 'Content-Type': 'text/css' })
		applyContentSecurityPolicy(css)
		expect(css.has('Content-Security-Policy-Report-Only')).toBe(false)

		const upstream = new Headers({ 'Content-Type': 'text/html', 'Content-Security-Policy-Report-Only': 'default-src \'none\'' })
		applyContentSecurityPolicy(upstream)
		expect(upstream.get('Content-Security-Policy-Report-Only')).toBe('default-src \'none\'')
	})
})

describe('csp report parsing', () => {
	it('parses legacy report-uri payloads and strips query strings', () => {
		const [violation] = parseCspReports({
			'csp-report': {
				'document-uri': 'https://blog.sakimu.com/archive?token=secret#x',
				'effective-directive': 'script-src-elem',
				'blocked-uri': 'https://evil.example/x.js?a=1',
				'source-file': 'https://blog.sakimu.com/_nuxt/a.js',
				'line-number': 12,
				'disposition': 'report',
			},
		})
		expect(violation).toEqual({
			directive: 'script-src-elem',
			blocked: 'https://evil.example/x.js',
			document: 'https://blog.sakimu.com/archive',
			source: 'https://blog.sakimu.com/_nuxt/a.js',
			line: 12,
			disposition: 'report',
		})
	})

	it('parses Reporting API arrays, caps the batch and drops browser-extension noise', () => {
		const make = (blockedURL: string) => ({ type: 'csp-violation', body: { effectiveDirective: 'img-src', blockedURL, documentURL: 'https://blog.sakimu.com/', disposition: 'report' } })
		const reports = parseCspReports([
			make('chrome-extension://abc/icon.png'),
			make('https://cdn.example/a.png'),
			...Array.from({ length: 20 }, () => make('https://cdn.example/b.png')),
		])
		expect(reports.length).toBe(9)
		expect(reports[0]?.blocked).toBe('https://cdn.example/a.png')
	})

	it('strips control characters to prevent log-line injection', () => {
		const [violation] = parseCspReports({
			'csp-report': {
				'document-uri': 'https://blog.sakimu.com/\r\nforged=true',
				'effective-directive': 'script-src\u0000\nfake',
				'blocked-uri': 'https://evil.example/a\t\r\nb.js',
			},
		})
		expect(violation).toEqual({
			directive: 'script-src fake',
			blocked: 'https://evil.example/a b.js',
			document: 'https://blog.sakimu.com/ forged=true',
			source: '',
			line: undefined,
			disposition: 'report',
		})
	})

	it('ignores malformed payloads', () => {
		expect(parseCspReports(null)).toEqual([])
		expect(parseCspReports('nope')).toEqual([])
		expect(parseCspReports({ body: {} })).toEqual([])
	})
})

describe('csp report endpoint', () => {
	const post = (body: BodyInit, headers?: HeadersInit) => {
		const merged = new Headers({ 'Content-Type': 'application/csp-report' })
		if (headers) {
			for (const [key, value] of new Headers(headers).entries())
				merged.set(key, value)
		}
		return new Request(`https://blog.sakimu.com${cspReportPath}`, { method: 'POST', body, headers: merged })
	}

	it('logs a compact violation and answers 204 without a body', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		const response = await handleCspReport(post(JSON.stringify({ 'csp-report': { 'effective-directive': 'font-src', 'blocked-uri': 'https://f.example/x.woff2', 'document-uri': 'https://blog.sakimu.com/' } })))
		expect(response.status).toBe(204)
		expect(await response.text()).toBe('')
		expect(response.headers.get('Cache-Control')).toBe('no-store')
		expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
		expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false)
		expect(warn).toHaveBeenCalledTimes(1)
		expect(JSON.parse(warn.mock.calls[0]![0] as string)).toMatchObject({ event: 'csp-violation', directive: 'font-src' })
		warn.mockRestore()
	})

	it('rejects non-POST, wrong media type, oversized (including chunked), and malformed requests without logging', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		for (const method of ['GET', 'OPTIONS']) {
			const res = await handleCspReport(new Request(`https://blog.sakimu.com${cspReportPath}`, { method }))
			expect(res.status, method).toBe(405)
			expect(res.headers.get('Allow')).toBe('POST')
			expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
			expect(res.headers.has('Access-Control-Allow-Origin')).toBe(false)
		}

		for (const badType of ['text/plain', 'application/x-www-form-urlencoded']) {
			const res415 = await handleCspReport(post('{"a":1}', { 'Content-Type': badType }))
			expect(res415.status, badType).toBe(415)
			expect(res415.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
		}

		expect((await handleCspReport(post('x'.repeat(9000)))).status).toBe(413)
		expect((await handleCspReport(post('{"a":1}', { 'Content-Length': '99999' }))).status).toBe(413)
		expect((await handleCspReport(post(JSON.stringify({ 'csp-report': { 'effective-directive': 'img-src' } }), { 'Content-Length': '-1' }))).status).toBe(204)
		expect((await handleCspReport(post(JSON.stringify({ 'csp-report': { 'effective-directive': 'img-src' } }), { 'Content-Length': 'invalid' }))).status).toBe(204)

		// Chunked stream exceeding 8 KiB without Content-Length header
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array(5000).fill(97))
				controller.enqueue(new Uint8Array(5000).fill(98))
				controller.close()
			},
		})
		const streamReq = new Request(`https://blog.sakimu.com${cspReportPath}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/reports+json' },
			body: stream,
			duplex: 'half',
		} as RequestInit)
		const streamRes = await handleCspReport(streamReq)
		expect(streamRes.status).toBe(413)
		expect(streamRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')

		expect((await handleCspReport(post('not json'))).status).toBe(204)
		expect(warn).not.toHaveBeenCalled()
		warn.mockRestore()
	})
})
