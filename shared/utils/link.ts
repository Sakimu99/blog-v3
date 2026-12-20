import { isPathFile } from 'site-config-stack/urls'

const domainTip: Record<string, string> = {
	'github.io': 'GitHub Pages 域名',
	'netlify.app': 'Netlify 域名',
	'pages.dev': 'Cloudflare 域名',
	'thisis.host': '纸鹿提供的域名',
	'vercel.app': 'Vercel 域名',
	'zeabur.app': 'Zeabur 域名',
}

/** 常见二级 ICANN 公共后缀（避免引入 ~87KB 的完整 parse-domain PSL 字典树） */
const icannMultiPartSuffixes = new Set([
	'ac.cn',
	'ac.jp',
	'ac.uk',
	'co.in',
	'co.jp',
	'co.kr',
	'co.nz',
	'co.uk',
	'com.au',
	'com.br',
	'com.cn',
	'com.es',
	'com.hk',
	'com.mo',
	'com.mx',
	'com.my',
	'com.pl',
	'com.ru',
	'com.sg',
	'com.tr',
	'com.tw',
	'com.ua',
	'com.vn',
	'ed.jp',
	'edu.au',
	'edu.cn',
	'edu.hk',
	'edu.tw',
	'go.jp',
	'gov.cn',
	'gov.hk',
	'gov.tw',
	'gov.uk',
	'idv.tw',
	'ne.jp',
	'net.au',
	'net.cn',
	'net.hk',
	'net.tw',
	'or.jp',
	'or.kr',
	'org.au',
	'org.cn',
	'org.hk',
	'org.tw',
	'org.uk',
])

/** 托管平台私有后缀：useIcann=false 时作为后缀保留子域，useIcann=true 时按 ICANN 归为平台主域 */
const privateHostingSuffixes = new Set([
	'blogspot.com',
	'eu.org',
	'github.io',
	'gitlab.io',
	'netlify.app',
	'pages.dev',
	'thisis.host',
	'vercel.app',
	'wordpress.com',
	'workers.dev',
	'zeabur.app',
])

const schemePrefixPattern = /^[a-z][a-z\d+.-]*:\/\//i
const bareHostPattern = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$)/i
const ipv4Pattern = /^(?:\d{1,3}\.){3}\d{1,3}$/
const trailingDotPattern = /\.+$/
const whitespacePattern = /\s+/

export function getDomain(url: string) {
	const value = url.trim()
	if (!value)
		return url

	let candidate: string | undefined
	if (schemePrefixPattern.test(value))
		candidate = value
	else if (value.startsWith('//'))
		candidate = `https:${value}`
	else if (bareHostPattern.test(value))
		candidate = `https://${value}`

	if (!candidate)
		return url

	try {
		const hostname = new URL(candidate).hostname.replace(trailingDotPattern, '').toLowerCase()
		return hostname || url
	}
	catch {
		return url
	}
}

export function getMainDomain(url: string, useIcann?: boolean) {
	const hostname = getDomain(url)
	if (!hostname || hostname.startsWith('[') || ipv4Pattern.test(hostname))
		return hostname

	const labels = hostname.split('.').filter(Boolean)
	if (labels.length <= 2)
		return hostname

	const lastTwo = `${labels.at(-2)}.${labels.at(-1)}`
	if (!useIcann && privateHostingSuffixes.has(lastTwo))
		return `${labels.at(-3)}.${lastTwo}`
	if (icannMultiPartSuffixes.has(lastTwo))
		return `${labels.at(-3)}.${lastTwo}`
	return lastTwo
}

export function getDomainType(mainDomain: string) {
	return domainTip[mainDomain]
}

const githubUsernameRegex = /github\.com\/([a-zA-Z0-9-]+)(?:\/[^/]+)?(\/?)$/

export function getGithubUsername(url?: string) {
	if (!url)
		return ''
	return url.match(githubUsernameRegex)?.[1] ?? ''
}

const protocolPattern = /^[a-z][a-z\d+.-]*:/i

function hasControlCharacter(value: string) {
	return [...value].some((char) => {
		const code = char.charCodeAt(0)
		return code <= 0x1F || code === 0x7F
	})
}

/** 返回可安全渲染的站内链接或 HTTP(S) 链接。 */
export function getSafeLink(url?: string) {
	const value = url?.trim()
	if (!value || hasControlCharacter(value))
		return

	if (value.startsWith('#'))
		return value
	if (value.startsWith('//'))
		return
	if (!protocolPattern.test(value))
		return value

	try {
		const parsed = new URL(value)
		return parsed.protocol === 'http:' || parsed.protocol === 'https:'
			? parsed.toString()
			: undefined
	}
	catch {

	}
}

export function isHttpLink(url?: string) {
	const safeUrl = getSafeLink(url)
	return safeUrl?.startsWith('http://') || safeUrl?.startsWith('https://') || false
}

export function isExtLink(url?: string) {
	const safeUrl = getSafeLink(url)
	return !!safeUrl && (isHttpLink(safeUrl) || !!isPathFile(safeUrl))
}

export function safelyDecodeUriComponent(str: string) {
	try {
		return decodeURIComponent(str)
	}
	catch {
		return str
	}
}

/** 合并外部新标签页链接的 rel，避免 rehype/MDC 透传 rel="nofollow" 覆盖 noopener noreferrer。 */
export function mergeExternalRel(existingRel?: string): string {
	const tokens = new Set((existingRel ?? '').split(whitespacePattern).filter(Boolean))
	tokens.add('noopener')
	tokens.add('noreferrer')
	return [...tokens].join(' ')
}
