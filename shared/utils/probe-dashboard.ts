export const PROBE_POLL_BASE_MS = 60_000
export const PROBE_POLL_MAX_MS = 300_000
export const PROBE_STALE_WINDOW_MS = 3 * 60_000
export const PROBE_FETCH_TIMEOUT_MS = 10_000

/** 连续失败时按 60s -> 120s -> 240s -> 300s 退避，避免后端异常期间高频空打接口。 */
export function nextPollDelayMs(consecutiveFailures: number): number {
	if (consecutiveFailures <= 0)
		return PROBE_POLL_BASE_MS
	const factor = 2 ** Math.min(consecutiveFailures, 4)
	return Math.min(PROBE_POLL_MAX_MS, PROBE_POLL_BASE_MS * factor)
}

/** 结合 Worker 的 3 分钟在线窗口，判断当前展示快照是否已过期。 */
export function isSnapshotStale(
	generatedAt: number | null | undefined,
	nowMs: number,
	windowMs = PROBE_STALE_WINDOW_MS,
): boolean {
	if (!generatedAt || !Number.isFinite(generatedAt))
		return false
	return nowMs - generatedAt > windowMs
}

/** 标签页从后台切回前台时，如无快照或超过一个轮询周期则立即同步。 */
export function shouldRefreshOnResume(
	generatedAt: number | null | undefined,
	nowMs: number,
	minAgeMs = PROBE_POLL_BASE_MS,
): boolean {
	if (!generatedAt || !Number.isFinite(generatedAt))
		return true
	return nowMs - generatedAt >= minAgeMs
}

/**
 * 将采样序列映射为 SVG 折线路径；按目标 viewBox 高度等比缩放，避免非 100px 高度图表顶部裁切。
 */
export function buildTrendLinePath(
	values: Array<number | null>,
	maxValue: number,
	height = 100,
	width = 600,
): string {
	if (values.length < 2 || !Number.isFinite(maxValue) || maxValue <= 0 || !Number.isFinite(height) || height <= 0)
		return ''

	let path = ''
	let connected = false

	values.forEach((value, index) => {
		if (value === null || !Number.isFinite(value)) {
			connected = false
			return
		}
		const x = (index / (values.length - 1)) * width
		const ratio = Math.min(1, Math.max(0, value / maxValue))
		const y = height - ratio * height
		path += `${connected ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `
		connected = true
	})

	return path.trim()
}
