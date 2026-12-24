import type { ProbeEnv } from './probes'
import { applyContentSecurityPolicy, cspReportPath, handleCspReport } from './csp'
import {
	handleProbeApi,
	purgeExpiredProbeData,
	runNetworkProbes,
} from './probes'
import { applySecurityHeaders, isAllowedMethod } from './security'

export interface Env extends ProbeEnv {
	PAGES_ORIGIN?: string
}

const defaultPagesOrigin = 'https://blog-v3-ac6.pages.dev'
const cleanupCron = '17 2 * * *'
const originTimeoutMs = 10_000
const immutableAssetPrefixes = ['/_nuxt/', '/fonts/', '/_ipx/', '/assets/']
const cacheableFeedPaths = new Set(['/atom.xml', '/feed.json', '/zhilu.opml', '/sitemap.xml', '/llms.txt', '/robots.txt', '/api/search.json', '/search-index.json'])
const forwardedRequestHeaders = ['If-Modified-Since', 'If-None-Match', 'Range', 'If-Range'] as const
const maxForwardedHeaderLength = 512
const trailingSlashPattern = /\/+$/

function hasMalformedPercentEncoding(pathname: string): boolean {
	try {
		const decoded = decodeURIComponent(pathname)
		return decoded.includes('\0')
	}
	catch {
		return true
	}
}

function isNoIndexPath(pathname?: string): boolean {
	return Boolean(pathname && (
		pathname.startsWith('/api/')
		|| pathname === '/search-index.json'
		|| pathname === '/preview'
		|| pathname.startsWith('/preview/')
		|| pathname === '/404.html'
	))
}

export function isImmutableAssetPath(pathname: string): boolean {
	return immutableAssetPrefixes.some(prefix => pathname.startsWith(prefix))
}

export function createOriginRequest(request: Request, pagesOrigin: string): Request {
	const incomingUrl = new URL(request.url)
	const originUrl = new URL(incomingUrl.pathname + incomingUrl.search, pagesOrigin)
	const headers = new Headers()

	const accept = request.headers.get('Accept')
	headers.set('Accept', accept && accept.length <= maxForwardedHeaderLength ? accept : '*/*')
	const acceptLanguage = request.headers.get('Accept-Language')
	if (acceptLanguage && acceptLanguage.length <= maxForwardedHeaderLength)
		headers.set('Accept-Language', acceptLanguage)
	headers.set('Accept-Encoding', 'identity')
	headers.set('User-Agent', 'blog-v3-edge/1.0')

	for (const name of forwardedRequestHeaders) {
		const value = request.headers.get(name)
		if (value && value.length <= maxForwardedHeaderLength)
			headers.set(name, value)
	}

	return new Request(originUrl, {
		method: request.method,
		headers,
		redirect: 'manual',
	})
}

/**
 * 重写上游 Pages 域名返回的绝对重定向 Location，防止用户被跳离主域（绕过 Worker 安全头与 /api/probes）。
 */
export function rewriteOriginLocation(location: string, incomingOrigin: string, pagesOrigin: string): string {
	const normalizedPages = pagesOrigin.replace(trailingSlashPattern, '')
	if (location === normalizedPages)
		return `${incomingOrigin}/`
	if (location.startsWith(`${normalizedPages}/`) || location.startsWith(`${normalizedPages}?`) || location.startsWith(`${normalizedPages}#`))
		return `${incomingOrigin}${location.slice(normalizedPages.length)}`
	return location
}

export function createSecureResponse(
	response: Response,
	incomingOrigin?: string,
	pagesOrigin?: string,
	pathname?: string,
): Response {
	const headers = new Headers(response.headers)
	if (incomingOrigin && pagesOrigin) {
		const location = headers.get('Location')
		if (location)
			headers.set('Location', rewriteOriginLocation(location, incomingOrigin, pagesOrigin))
	}
	applySecurityHeaders(headers)
	applyContentSecurityPolicy(headers)
	if (response.status >= 400 || isNoIndexPath(pathname))
		headers.set('X-Robots-Tag', 'noindex, nofollow')
	if (response.status >= 500 || response.status === 404 || pathname === '/404.html')
		headers.set('Cache-Control', 'no-store')
	const noBody = response.status === 204 || response.status === 304
	if (noBody && response.body)
		void response.body.cancel().catch(() => undefined)
	return new Response(noBody ? null : response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	})
}

function createErrorResponse(status: number, message: string, extraHeaders?: HeadersInit): Response {
	const headers = new Headers(extraHeaders)
	headers.set('Content-Type', 'text/plain; charset=utf-8')
	headers.set('Cache-Control', 'no-store')
	headers.set('X-Robots-Tag', 'noindex, nofollow')
	applySecurityHeaders(headers)
	return new Response(message, { status, headers })
}

export function getOriginFetchInit(pathname: string, signal: AbortSignal): RequestInit {
	if (pathname === '/servers' || pathname === '/servers/')
		return { cache: 'no-store', redirect: 'manual', signal }
	if (isImmutableAssetPath(pathname) || cacheableFeedPaths.has(pathname))
		return { cf: { cacheEverything: true }, redirect: 'manual', signal } as RequestInit
	return { redirect: 'manual', signal }
}

function isTimeoutError(error: unknown): boolean {
	return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url)

		if (hasMalformedPercentEncoding(url.pathname))
			return createErrorResponse(400, 'Bad Request')

		if (url.pathname === '/api/probes' || url.pathname.startsWith('/api/probes/'))
			return handleProbeApi(request, env)

		if (url.pathname === cspReportPath)
			return handleCspReport(request)

		if (!isAllowedMethod(request.method))
			return createErrorResponse(405, 'Method Not Allowed', { Allow: 'GET, HEAD' })

		const pagesOrigin = env.PAGES_ORIGIN || defaultPagesOrigin
		try {
			const originRequest = createOriginRequest(request, pagesOrigin)
			const signal = AbortSignal.timeout(originTimeoutMs)
			const response = await fetch(originRequest, getOriginFetchInit(url.pathname, signal))
			return createSecureResponse(response, url.origin, pagesOrigin, url.pathname)
		}
		catch (error) {
			if (isTimeoutError(error))
				return createErrorResponse(504, 'Gateway Timeout')
			return createErrorResponse(502, 'Bad Gateway')
		}
	},

	async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
		if (controller.cron === cleanupCron)
			ctx.waitUntil(purgeExpiredProbeData(env))
		else
			ctx.waitUntil(runNetworkProbes(env))
	},
} satisfies ExportedHandler<Env>
