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

	it('ignores malformed payloads', () => {
		expect(parseCspReports(null)).toEqual([])
		expect(parseCspReports('nope')).toEqual([])
		expect(parseCspReports({ body: {} })).toEqual([])
	})
})

describe('csp report endpoint', () => {
	const post = (body: string, headers?: HeadersInit) =>
		new Request(`https://blog.sakimu.com${cspReportPath}`, { method: 'POST', body, headers })

	it('logs a compact violation and answers 204 without a body', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		const response = await handleCspReport(post(JSON.stringify({ 'csp-report': { 'effective-directive': 'font-src', 'blocked-uri': 'https://f.example/x.woff2', 'document-uri': 'https://blog.sakimu.com/' } })))
		expect(response.status).toBe(204)
		expect(await response.text()).toBe('')
		expect(response.headers.get('Cache-Control')).toBe('no-store')
		expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
		expect(warn).toHaveBeenCalledTimes(1)
		expect(JSON.parse(warn.mock.calls[0]![0] as string)).toMatchObject({ event: 'csp-violation', directive: 'font-src' })
		warn.mockRestore()
	})

	it('rejects non-POST, oversized and malformed requests without logging', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		const getRes = await handleCspReport(new Request(`https://blog.sakimu.com${cspReportPath}`))
		expect(getRes.status).toBe(405)
		expect(getRes.headers.get('Allow')).toBe('POST')
		expect((await handleCspReport(post('x'.repeat(9000)))).status).toBe(413)
		expect((await handleCspReport(post('{"a":1}', { 'Content-Length': '99999' }))).status).toBe(413)
		expect((await handleCspReport(post('not json'))).status).toBe(204)
		expect(warn).not.toHaveBeenCalled()
		warn.mockRestore()
	})
})
