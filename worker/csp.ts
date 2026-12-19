import { applySecurityHeaders } from './security'

/**
 * 内容安全策略（仅报告模式）。
 *
 * 目前页面依赖内联脚本（Nuxt payload / unhead）与内联样式，因此 script/style 仍放行 'unsafe-inline'，
 * 这一阶段的目标是：1) 立刻对 object/base/form/frame-ancestors 建立约束；2) 用真实浏览器的违规报告
 * 摸清第三方依赖清单，之后再收紧到 nonce/hash 并改为强制执行（Content-Security-Policy）。
 */
export const cspReportPath = '/api/csp-report'

const policyDirectives: Record<string, string[]> = {
	'default-src': ['\'self\''],
	'script-src': [
		'\'self\'',
		'\'unsafe-inline\'',
		'https://cloud.umami.is',
		'https://static.cloudflareinsights.com',
		'https://giscus.app',
		'https://esm.sh',
	],
	'style-src': [
		'\'self\'',
		'\'unsafe-inline\'',
		'https://fonts.googleapis.cn',
		'https://fonts.bytedance.com',
		'https://lib.baomitu.com',
	],
	'img-src': ['\'self\'', 'data:', 'blob:', 'https:'],
	'font-src': ['\'self\'', 'data:', 'https:'],
	'media-src': ['\'self\'', 'https:'],
	'connect-src': [
		'\'self\'',
		'https://cloud.umami.is',
		'https://api-gateway.umami.dev',
		'https://cloudflareinsights.com',
	],
	'frame-src': ['https://giscus.app'],
	'worker-src': ['\'self\'', 'blob:'],
	'object-src': ['\'none\''],
	'base-uri': ['\'self\''],
	'form-action': ['\'self\''],
	'frame-ancestors': ['\'none\''],
	'report-uri': [cspReportPath],
}

export const contentSecurityPolicyReportOnly = Object.entries(policyDirectives)
	.map(([directive, sources]) => `${directive} ${sources.join(' ')}`)
	.join('; ')

/** 仅对 HTML 文档附加 CSP；上游已设置时不覆盖。 */
export function applyContentSecurityPolicy(headers: Headers) {
	if (headers.has('Content-Security-Policy-Report-Only'))
		return
	if (!headers.get('Content-Type')?.toLowerCase().includes('text/html'))
		return
	headers.set('Content-Security-Policy-Report-Only', contentSecurityPolicyReportOnly)
}

const maxReportBytes = 8 * 1024
const maxFieldLength = 256
/** 浏览器扩展、翻译插件等产生的噪声，与站点自身无关 */
const noiseSourcePattern = /^(?:chrome-extension|moz-extension|safari-extension|safari-web-extension|webkit-masked-url|about|edge):/i

const queryOrHashPattern = /[?#]/
export interface CspViolation {
	directive: string
	blocked: string
	document: string
	source: string
	line?: number
	disposition: string
}

/** 只保留排查所需的字段，并截断长度/去掉查询串，避免把用户地址栏参数写进日志。 */
function clean(value: unknown): string {
	if (typeof value !== 'string')
		return ''
	const withoutQuery = value.split(queryOrHashPattern)[0] ?? ''
	return withoutQuery.slice(0, maxFieldLength)
}

function toViolation(raw: unknown): CspViolation | null {
	if (!raw || typeof raw !== 'object')
		return null
	const report = raw as Record<string, unknown>
	// 旧版 report-uri：{ "csp-report": { "blocked-uri": ... } }；Reporting API：{ type, body: { blockedURL ... } }
	const legacy = report['csp-report']
	const body = (legacy && typeof legacy === 'object' ? legacy : report.body ?? report) as Record<string, unknown>

	const directive = clean(body['effective-directive'] ?? body.effectiveDirective ?? body['violated-directive'] ?? body.violatedDirective)
	const blocked = clean(body['blocked-uri'] ?? body.blockedURL ?? body.blockedUri)
	if (!directive)
		return null
	const source = clean(body['source-file'] ?? body.sourceFile)
	if (noiseSourcePattern.test(blocked) || noiseSourcePattern.test(source))
		return null

	const line = Number(body['line-number'] ?? body.lineNumber)
	return {
		directive,
		blocked: blocked || 'inline',
		document: clean(body['document-uri'] ?? body.documentURL ?? body.documentUri),
		source,
		line: Number.isInteger(line) && line > 0 ? line : undefined,
		disposition: clean(body.disposition) || 'report',
	}
}

/** 解析一次上报（对象或 Reporting API 的数组），最多取 10 条。 */
export function parseCspReports(payload: unknown): CspViolation[] {
	const items = Array.isArray(payload) ? payload.slice(0, 10) : [payload]
	return items.map(toViolation).filter((item): item is CspViolation => item !== null)
}

function noContent(status = 204, extraHeaders?: HeadersInit): Response {
	const headers = new Headers(extraHeaders)
	headers.set('Cache-Control', 'no-store')
	applySecurityHeaders(headers)
	return new Response(null, { status, headers })
}

/**
 * 接收 CSP 违规报告，写入 Workers Logs（已开启 observability）。
 * 不落库、不回显；大小受限；无法解析的请求直接 204，避免被当作探测接口。
 */
export async function handleCspReport(request: Request): Promise<Response> {
	if (request.method !== 'POST')
		return noContent(405, { Allow: 'POST' })

	const declared = Number(request.headers.get('Content-Length') ?? 0)
	if (declared > maxReportBytes)
		return noContent(413)

	const text = await request.text()
	if (text.length > maxReportBytes)
		return noContent(413)

	try {
		for (const violation of parseCspReports(JSON.parse(text)))
			console.warn(JSON.stringify({ event: 'csp-violation', ...violation }))
	}
	catch {
		// 忽略格式错误的上报
	}
	return noContent()
}
