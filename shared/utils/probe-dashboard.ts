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
