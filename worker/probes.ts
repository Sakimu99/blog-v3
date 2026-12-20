import type {
	ProbeDashboardResponse,
	ProbeMetricTrend,
	ProbeNetworkTrend,
	ProbeServerId,
	ProbeServerSnapshot,
} from '../shared/server-probes'
import { connect } from 'cloudflare:sockets'
import { probeServers } from '../shared/server-probes'
import { applySecurityHeaders } from './security'

const HEARTBEAT_PATH_PATTERN = /^\/api\/probes\/heartbeat\/([a-z0-9-]+)$/
const VALID_HOSTNAME_PATTERN = /^[a-z0-9.-]+$/i
const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const DECIMAL_DIGITS_PATTERN = /^\d+$/
const maxTokenLength = 256
const maxIfNoneMatchLength = 512
const textEncoder = new TextEncoder()

export interface ProbeEnv {
	DB: D1Database
	PROBE_TARGETS_JSON?: string
	PROBE_TOKENS_JSON?: string
}

interface MetricRow {
	recorded_at: number
	cpu_percent: number
	memory_used_bytes: number
	memory_total_bytes: number
	disk_used_bytes: number
	disk_total_bytes: number
	load_1: number
	uptime_seconds: number
}

interface NetworkRow {
	recorded_at: number
	reachable: number
	latency_ms: number | null
}

interface AgentMetrics {
	cpuPercent: number
	memoryUsedBytes: number
	memoryTotalBytes: number
	diskUsedBytes: number
	diskTotalBytes: number
	load1: number
	uptimeSeconds: number
}

const historyWindowMs = 24 * 60 * 60 * 1000
const retentionWindowMs = 30 * historyWindowMs
const onlineWindowMs = 3 * 60 * 1000
const maxBodyBytes = 2048
const defaultD1BatchChunkSize = 50
const serverIds = new Set<string>(probeServers.map(server => server.id))

/**
 * 分块执行 D1 batch，防止节点数增长后超过 D1 单次 batch 语句上限。
 */
export async function runD1Batch(
	db: D1Database,
	statements: D1PreparedStatement[],
	chunkSize = defaultD1BatchChunkSize,
): Promise<D1Result[]> {
	if (statements.length === 0)
		return []
	const safeChunkSize = Math.max(1, chunkSize)
	const results: D1Result[] = []
	for (let offset = 0; offset < statements.length; offset += safeChunkSize) {
		const chunk = statements.slice(offset, offset + safeChunkSize)
		const chunkResults = await db.batch(chunk)
		results.push(...chunkResults)
	}
	return results
}

function stripControlChars(input: string): string {
	let out = ''
	let prevWasControl = false
	for (let i = 0; i < input.length; i++) {
		const code = input.charCodeAt(i)
		if (code <= 0x1F || code === 0x7F) {
			if (!prevWasControl) {
				out += ' '
				prevWasControl = true
			}
		}
		else {
			out += input[i]
			prevWasControl = false
		}
	}
	return out
}

function errorSummary(error: unknown): string {
	return error instanceof Error ? stripControlChars(error.message).trim().slice(0, 200) : 'unknown_error'
}

function secureJson(body: unknown, status = 200, extraHeaders?: HeadersInit): Response {
	const headers = new Headers(extraHeaders)
	headers.set('Content-Type', 'application/json; charset=utf-8')
	if (!headers.has('Cache-Control'))
		headers.set('Cache-Control', 'no-store')
	headers.set('X-Robots-Tag', 'noindex, nofollow')
	applySecurityHeaders(headers)
	return new Response(JSON.stringify(body), { status, headers })
}

function parseObject(value: string | undefined): Record<string, unknown> {
	if (!value)
		return {}

	try {
		const parsed: unknown = JSON.parse(value)
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
			return parsed as Record<string, unknown>
	}
	catch {
		// Secrets are optional in local builds and are configured separately before deployment.
	}

	return {}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isNumberInRange(value: unknown, minimum: number, maximum: number): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum
}

function isIntegerInRange(value: unknown, minimum: number, maximum: number): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum
}

/**
 * 使用 SHA-256 固定长度摘要后逐字节异或比较，避免长度或前缀时序侧信道泄露。
 */
export async function safeTokenEqual(actual: string, expected: string): Promise<boolean> {
	if (!actual || !expected || actual.length > maxTokenLength || expected.length > maxTokenLength)
		return false

	const [actualDigest, expectedDigest] = await Promise.all([
		crypto.subtle.digest('SHA-256', textEncoder.encode(actual)),
		crypto.subtle.digest('SHA-256', textEncoder.encode(expected)),
	])
	const a = new Uint8Array(actualDigest)
	const b = new Uint8Array(expectedDigest)
	let mismatch = a.length ^ b.length
	for (let index = 0; index < a.length; index++)
		mismatch |= (a[index] ?? 0) ^ (b[index] ?? 0)

	return mismatch === 0
}

async function readJsonBody(request: Request): Promise<
	{ value: unknown, error: null }
	| { value: null, error: 'too-large' | 'invalid' }
> {
	const rawContentLength = request.headers.get('Content-Length')
	if (rawContentLength !== null) {
		const trimmedCl = rawContentLength.trim()
		if (!DECIMAL_DIGITS_PATTERN.test(trimmedCl))
			return { value: null, error: 'invalid' }
		if (Number(trimmedCl) > maxBodyBytes)
			return { value: null, error: 'too-large' }
	}

	const reader = request.body?.getReader()
	if (!reader)
		return { value: null, error: 'invalid' }

	const chunks: Uint8Array[] = []
	let length = 0

	try {
		while (true) {
			const { done, value } = await reader.read()
			if (done)
				break

			length += value.byteLength
			if (length > maxBodyBytes) {
				await reader.cancel()
				return { value: null, error: 'too-large' }
			}
			chunks.push(value)
		}
	}
	catch {
		return { value: null, error: 'invalid' }
	}
	finally {
		reader.releaseLock()
	}

	try {
		const bytes = new Uint8Array(length)
		let offset = 0
		for (const chunk of chunks) {
			bytes.set(chunk, offset)
			offset += chunk.byteLength
		}
		return { value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown, error: null }
	}
	catch {
		return { value: null, error: 'invalid' }
	}
}

function validateAgentMetrics(value: unknown): AgentMetrics | null {
	if (!isRecord(value))
		return null

	const cpuPercent = value.cpuPercent
	const memoryUsedBytes = value.memoryUsedBytes
	const memoryTotalBytes = value.memoryTotalBytes
	const diskUsedBytes = value.diskUsedBytes
	const diskTotalBytes = value.diskTotalBytes
	const load1 = value.load1
	const uptimeSeconds = value.uptimeSeconds

	if (!isNumberInRange(cpuPercent, 0, 100)
		|| !isIntegerInRange(memoryUsedBytes, 0, Number.MAX_SAFE_INTEGER)
		|| !isIntegerInRange(memoryTotalBytes, 1, Number.MAX_SAFE_INTEGER)
		|| memoryUsedBytes > memoryTotalBytes
		|| !isIntegerInRange(diskUsedBytes, 0, Number.MAX_SAFE_INTEGER)
		|| !isIntegerInRange(diskTotalBytes, 1, Number.MAX_SAFE_INTEGER)
		|| diskUsedBytes > diskTotalBytes
		|| !isNumberInRange(load1, 0, 1_000_000)
		|| !isIntegerInRange(uptimeSeconds, 0, Number.MAX_SAFE_INTEGER)) {
		return null
	}

	return {
		cpuPercent,
		memoryUsedBytes,
		memoryTotalBytes,
		diskUsedBytes,
		diskTotalBytes,
		load1,
		uptimeSeconds,
	}
}

const etagSplitPattern = /,/
const weakPrefixPattern = /^W\//i

function fnv1aHex(input: string): string {
	let hash = 0x811C9DC5
	for (let i = 0; i < input.length; i++) {
		hash ^= input.charCodeAt(i)
		hash = Math.imul(hash, 0x01000193)
	}
	return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * 基于所有节点的稳定快照字段计算弱 ETag（刻意排除每次请求都会变化的 generatedAt），
 * 使前端每分钟轮询在数据未变时命中 304 Not Modified，零载荷传输。
 */
export function computeDashboardEtag(dashboard: ProbeDashboardResponse, includeHistory: boolean): string {
	const stable = dashboard.servers.map(s => [
		s.id,
		s.online,
		s.latencyMs,
		s.lastNetworkCheck,
		s.lastHeartbeat,
		s.metrics?.cpuPercent,
		s.metrics?.memoryUsedBytes,
		s.metrics?.diskUsedBytes,
		s.metrics?.load1,
		s.metrics?.uptimeSeconds,
		s.history.metrics.length,
		s.history.metrics.at(-1)?.at,
		s.history.network.length,
		s.history.network.at(-1)?.at,
	])
	return `W/"probes-${includeHistory ? 'full' : 'lite'}-${fnv1aHex(JSON.stringify(stable))}"`
}

export function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
	if (!ifNoneMatch || ifNoneMatch.length > maxIfNoneMatchLength)
		return false
	const target = etag.replace(weakPrefixPattern, '')
	for (const raw of ifNoneMatch.split(etagSplitPattern)) {
		const candidate = raw.trim()
		if (candidate === '*' || candidate.replace(weakPrefixPattern, '') === target)
			return true
	}
	return false
}

export async function handleProbeApi(request: Request, env: ProbeEnv): Promise<Response> {
	const url = new URL(request.url)
	const pathname = url.pathname

	if (pathname === '/api/probes') {
		if (request.method !== 'GET' && request.method !== 'HEAD')
			return secureJson({ error: 'method_not_allowed' }, 405, { Allow: 'GET, HEAD' })

		try {
			if (request.method === 'HEAD') {
				// 仅执行轻量探活查询，避免 HEAD 扫描 24 小时全量历史后丢弃响应体
				await env.DB.prepare('SELECT 1').first()
				return new Response(null, { headers: responseHeaders() })
			}
			const includeHistory = url.searchParams.get('history') !== '0'
			const dashboard = await readDashboard(env, includeHistory)
			const etag = computeDashboardEtag(dashboard, includeHistory)
			if (etagMatches(request.headers.get('If-None-Match'), etag)) {
				const headers = new Headers({
					'ETag': etag,
					'Cache-Control': 'private, no-cache',
					'X-Robots-Tag': 'noindex, nofollow',
				})
				applySecurityHeaders(headers)
				return new Response(null, { status: 304, headers })
			}
			return secureJson(dashboard, 200, {
				'ETag': etag,
				'Cache-Control': 'private, no-cache',
			})
		}
		catch (error) {
			console.error('Probe dashboard query failed:', errorSummary(error))
			return secureJson({ error: 'probe_data_unavailable' }, 503)
		}
	}

	const heartbeatMatch = pathname.match(HEARTBEAT_PATH_PATTERN)
	if (!heartbeatMatch)
		return secureJson({ error: 'not_found' }, 404)

	const serverId = heartbeatMatch[1] as ProbeServerId
	if (!serverIds.has(serverId))
		return secureJson({ error: 'not_found' }, 404)
	if (request.method !== 'POST')
		return secureJson({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
	if (request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json')
		return secureJson({ error: 'unsupported_media_type' }, 415)

	const tokens = parseObject(env.PROBE_TOKENS_JSON)
	const expectedToken = tokens[serverId]
	const authorization = request.headers.get('Authorization') ?? ''
	const actualToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''

	if (typeof expectedToken !== 'string' || expectedToken.length < 32)
		return secureJson({ error: 'probe_not_configured' }, 503)
	if (!(await safeTokenEqual(actualToken, expectedToken)))
		return secureJson({ error: 'unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer realm="probes"' })

	const body = await readJsonBody(request)
	if (body.error === 'too-large')
		return secureJson({ error: 'payload_too_large' }, 413)
	if (body.error)
		return secureJson({ error: 'invalid_payload' }, 400)

	const metrics = validateAgentMetrics(body.value)
	if (!metrics)
		return secureJson({ error: 'invalid_payload' }, 400)

	try {
		await env.DB.prepare('INSERT INTO probe_metrics (server_id, recorded_at, cpu_percent, memory_used_bytes, memory_total_bytes, disk_used_bytes, disk_total_bytes, load_1, uptime_seconds) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
			.bind(
				serverId,
				Date.now(),
				metrics.cpuPercent,
				metrics.memoryUsedBytes,
				metrics.memoryTotalBytes,
				metrics.diskUsedBytes,
				metrics.diskTotalBytes,
				metrics.load1,
				metrics.uptimeSeconds,
			)
			.run()
	}
	catch (error) {
		console.error('Probe heartbeat insert failed:', serverId, errorSummary(error))
		return secureJson({ error: 'probe_data_unavailable' }, 503)
	}

	return secureJson({ accepted: true }, 202)
}

function responseHeaders(): Headers {
	const headers = new Headers({
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-store',
		'X-Robots-Tag': 'noindex, nofollow',
	})
	applySecurityHeaders(headers)
	return headers
}

function percent(used: number, total: number): number {
	return total > 0 ? Math.round((used / total) * 1000) / 10 : 0
}

function mapMetricTrend(row: MetricRow): ProbeMetricTrend {
	return {
		at: Number(row.recorded_at),
		cpuPercent: Number(row.cpu_percent),
		memoryPercent: percent(Number(row.memory_used_bytes), Number(row.memory_total_bytes)),
		diskPercent: percent(Number(row.disk_used_bytes), Number(row.disk_total_bytes)),
	}
}

function mapNetworkTrend(row: NetworkRow): ProbeNetworkTrend {
	return {
		at: Number(row.recorded_at),
		reachable: Number(row.reachable) === 1,
		latencyMs: row.latency_ms === null ? null : Number(row.latency_ms),
	}
}

async function readDashboard(env: ProbeEnv, includeHistory: boolean): Promise<ProbeDashboardResponse> {
	const generatedAt = Date.now()
	const since = generatedAt - historyWindowMs

	// 使用 D1 batch 将原本 12~24 次串行/并发往返合并为 1 次批量请求；
	// 历史查询按 DESC LIMIT 1500 取最新样本后再翻转，避免超过 1500 条时丢弃最新数据。
	const statements: D1PreparedStatement[] = []
	for (const server of probeServers) {
		statements.push(
			env.DB.prepare('SELECT recorded_at, cpu_percent, memory_used_bytes, memory_total_bytes, disk_used_bytes, disk_total_bytes, load_1, uptime_seconds FROM probe_metrics WHERE server_id = ? ORDER BY recorded_at DESC LIMIT 1')
				.bind(server.id),
			env.DB.prepare('SELECT recorded_at, reachable, latency_ms FROM probe_network WHERE server_id = ? ORDER BY recorded_at DESC LIMIT 1')
				.bind(server.id),
		)
		if (includeHistory) {
			statements.push(
				env.DB.prepare('SELECT recorded_at, cpu_percent, memory_used_bytes, memory_total_bytes, disk_used_bytes, disk_total_bytes, load_1, uptime_seconds FROM probe_metrics WHERE server_id = ? AND recorded_at >= ? ORDER BY recorded_at DESC LIMIT 1500')
					.bind(server.id, since),
				env.DB.prepare('SELECT recorded_at, reachable, latency_ms FROM probe_network WHERE server_id = ? AND recorded_at >= ? ORDER BY recorded_at DESC LIMIT 1500')
					.bind(server.id, since),
			)
		}
	}

	const batchResults = await runD1Batch(env.DB, statements)
	const stride = includeHistory ? 4 : 2

	const servers: ProbeServerSnapshot[] = probeServers.map((server, idx) => {
		const base = idx * stride
		const latestMetric = (batchResults[base]?.results?.[0] as MetricRow | undefined) ?? null
		const latestNetwork = (batchResults[base + 1]?.results?.[0] as NetworkRow | undefined) ?? null
		const metricHistoryRows = includeHistory
			? [...((batchResults[base + 2]?.results as MetricRow[] | undefined) ?? [])].reverse()
			: []
		const networkHistoryRows = includeHistory
			? [...((batchResults[base + 3]?.results as NetworkRow[] | undefined) ?? [])].reverse()
			: []

		const latestMetricAt = latestMetric ? Number(latestMetric.recorded_at) : null
		const latestNetworkAt = latestNetwork ? Number(latestNetwork.recorded_at) : null
		const heartbeatIsFresh = latestMetricAt !== null && generatedAt - latestMetricAt <= onlineWindowMs
		const networkIsFresh = latestNetworkAt !== null && generatedAt - latestNetworkAt <= onlineWindowMs
		const online = networkIsFresh && latestNetwork
			? Number(latestNetwork.reachable) === 1
			: heartbeatIsFresh
				? true
				: null

		const metrics = latestMetric
			? {
					cpuPercent: Number(latestMetric.cpu_percent),
					memoryPercent: percent(Number(latestMetric.memory_used_bytes), Number(latestMetric.memory_total_bytes)),
					memoryUsedBytes: Number(latestMetric.memory_used_bytes),
					memoryTotalBytes: Number(latestMetric.memory_total_bytes),
					diskPercent: percent(Number(latestMetric.disk_used_bytes), Number(latestMetric.disk_total_bytes)),
					diskUsedBytes: Number(latestMetric.disk_used_bytes),
					diskTotalBytes: Number(latestMetric.disk_total_bytes),
					load1: Number(latestMetric.load_1),
					uptimeSeconds: Number(latestMetric.uptime_seconds),
				}
			: null

		return {
			id: server.id,
			name: server.name,
			region: server.region,
			online,
			latencyMs: latestNetwork && networkIsFresh && Number(latestNetwork.reachable) === 1
				? (latestNetwork.latency_ms === null ? null : Number(latestNetwork.latency_ms))
				: null,
			lastNetworkCheck: latestNetworkAt,
			lastHeartbeat: latestMetricAt,
			metrics,
			history: {
				metrics: metricHistoryRows.map(mapMetricTrend),
				network: networkHistoryRows.map(mapNetworkTrend),
			},
		}
	})

	return { generatedAt, historyHours: 24, servers }
}

interface ProbeTarget {
	hostname: string
	port: number
}

/**
 * 校验探针目标主机名：禁止控制字符、本地回环、链路本地（云元数据）与 RFC1918 内网地址。
 */
export function isSafeProbeHostname(rawHostname: string): boolean {
	if (!rawHostname || rawHostname.trim() !== rawHostname || rawHostname.length > 253)
		return false
	const hostname = rawHostname.toLowerCase()
	if (!VALID_HOSTNAME_PATTERN.test(hostname) || hostname.startsWith('.') || hostname.endsWith('.') || hostname.includes('..'))
		return false
	if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal'))
		return false

	const ipv4 = IPV4_PATTERN.exec(hostname)
	if (ipv4) {
		const [a, b, c, d] = ipv4.slice(1).map(Number) as [number, number, number, number]
		if (a > 255 || b > 255 || c > 255 || d > 255)
			return false
		if (a === 0 || a === 10 || a === 127)
			return false
		if (a === 169 && b === 254)
			return false
		if (a === 172 && b >= 16 && b <= 31)
			return false
		if (a === 192 && b === 168)
			return false
		if (a === 100 && b >= 64 && b <= 127)
			return false
		return true
	}

	return hostname.includes('.')
}

function parseTargets(value: string | undefined): Partial<Record<ProbeServerId, ProbeTarget>> {
	const parsed = parseObject(value)
	const targets: Partial<Record<ProbeServerId, ProbeTarget>> = {}

	for (const server of probeServers) {
		const rawTarget = parsed[server.id]
		if (!isRecord(rawTarget))
			continue

		const hostname = rawTarget.hostname
		const port = rawTarget.port
		if (typeof hostname !== 'string'
			|| !isSafeProbeHostname(hostname)
			|| !isIntegerInRange(port, 1, 65535)) {
			continue
		}

		targets[server.id] = { hostname, port }
	}

	return targets
}

async function checkTcpTarget(target: ProbeTarget): Promise<{ reachable: boolean, latencyMs: number | null }> {
	const startedAt = performance.now()
	let socket: ReturnType<typeof connect> | undefined
	let timer: ReturnType<typeof setTimeout> | undefined

	try {
		socket = connect({ hostname: target.hostname, port: target.port })
		// 提前挂载 catch 句柄，防止超时后延迟 reject 演变为未处理的 Promise 拒绝
		const opened = socket.opened
		void opened.catch(() => undefined)
		await Promise.race([
			opened,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error('TCP probe timed out')), 5000)
			}),
		])
		return { reachable: true, latencyMs: Math.round((performance.now() - startedAt) * 10) / 10 }
	}
	catch {
		return { reachable: false, latencyMs: null }
	}
	finally {
		if (timer)
			clearTimeout(timer)
		if (socket)
			await socket.close().catch(() => undefined)
	}
}

export async function runNetworkProbes(env: ProbeEnv): Promise<void> {
	const targets = parseTargets(env.PROBE_TARGETS_JSON)
	const configured = probeServers
		.map(server => ({ server, target: targets[server.id] }))
		.filter((item): item is { server: typeof probeServers[number], target: ProbeTarget } => Boolean(item.target))

	if (configured.length === 0)
		return

	const settled = await Promise.allSettled(
		configured.map(async ({ server, target }) => ({
			serverId: server.id,
			recordedAt: Date.now(),
			result: await checkTcpTarget(target),
		})),
	)

	const statements: D1PreparedStatement[] = []
	for (const entry of settled) {
		if (entry.status !== 'fulfilled') {
			console.error('Network probe execution failed:', errorSummary(entry.reason))
			continue
		}
		const { serverId, recordedAt, result } = entry.value
		statements.push(
			env.DB.prepare('INSERT INTO probe_network (server_id, recorded_at, reachable, latency_ms) VALUES (?, ?, ?, ?)')
				.bind(serverId, recordedAt, result.reachable ? 1 : 0, result.latencyMs),
		)
	}

	if (statements.length === 0)
		return

	try {
		await runD1Batch(env.DB, statements)
	}
	catch (error) {
		console.error('Network probe batch insert failed:', errorSummary(error))
	}
}

export async function purgeExpiredProbeData(env: ProbeEnv): Promise<void> {
	const cutoff = Date.now() - retentionWindowMs
	try {
		await runD1Batch(env.DB, [
			env.DB.prepare('DELETE FROM probe_metrics WHERE recorded_at < ?').bind(cutoff),
			env.DB.prepare('DELETE FROM probe_network WHERE recorded_at < ?').bind(cutoff),
		])
	}
	catch (error) {
		console.error('Probe data retention purge failed:', errorSummary(error))
	}
}
