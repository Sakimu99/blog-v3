import blogConfig from '~~/blog.config'

export type DateTimeUnit = 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second'

export interface ZonedDateParts {
	year: number
	month: number
	day: number
	hour: number
	minute: number
	second: number
}

const tzBracketPattern = /\[[^\]]+\]$/
const explicitTzPattern = /(?:Z|[+-]\d{2}:?\d{2})$/i
const plainDateTimePattern = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/
const spaceBetweenDateAndTimePattern = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>()

function getPartsFormatter(timeZone: string) {
	let formatter = partsFormatterCache.get(timeZone)
	if (!formatter) {
		formatter = new Intl.DateTimeFormat('en-US', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			hourCycle: 'h23',
		})
		partsFormatterCache.set(timeZone, formatter)
	}
	return formatter
}

/** 获取指定时区下的年月日时分秒数值。 */
export function getZonedParts(date: string | Date, timeZone = blogConfig.timeZone): ZonedDateParts {
	const d = typeof date === 'string' ? toDate(date) : date
	if (Number.isNaN(d.getTime()))
		throw new RangeError(`Invalid date: ${String(date)}`)

	const parts = getPartsFormatter(timeZone).formatToParts(d)
	const map: Record<string, number> = {}
	for (const part of parts) {
		if (part.type !== 'literal')
			map[part.type] = Number(part.value)
	}
	return {
		year: map.year!,
		month: map.month!,
		day: map.day!,
		hour: map.hour === 24 ? 0 : map.hour!,
		minute: map.minute!,
		second: map.second!,
	}
}

function getTimeZoneOffsetMs(date: Date, timeZone: string) {
	const parts = getZonedParts(date, timeZone)
	const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
	return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

function zonedPlainToDate(
	year: number,
	month: number,
	day: number,
	hour: number,
	minute: number,
	second: number,
	ms: number,
	timeZone: string,
): Date {
	// 校验日历合法性（避免 2026-02-31 静默溢出为 3 月）
	const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms))
	if (
		check.getUTCFullYear() !== year
		|| check.getUTCMonth() !== month - 1
		|| check.getUTCDate() !== day
		|| check.getUTCHours() !== hour
		|| check.getUTCMinutes() !== minute
		|| check.getUTCSeconds() !== second
	) {
		throw new RangeError(`Invalid calendar date: ${year}-${month}-${day}`)
	}

	const guessUtc = check.getTime()
	const offset1 = getTimeZoneOffsetMs(new Date(guessUtc), timeZone)
	const offset2 = getTimeZoneOffsetMs(new Date(guessUtc - offset1), timeZone)
	return new Date(guessUtc - offset2)
}

/**
 * 解析带时区或无时区的日期字符串为 Date（无时区时按 blogConfig.timeZone 解释）。
 * 兼容 Temporal ZonedDateTime 字符串（末尾 `[Asia/Shanghai]`）与文章 frontmatter 常见格式。
 */
export function toDate(date: string | Date): Date {
	if (date instanceof Date) {
		if (Number.isNaN(date.getTime()))
			throw new RangeError('Invalid Date instance')
		return date
	}

	const trimmed = date.trim().replace(tzBracketPattern, '')
	if (!trimmed)
		throw new RangeError('Empty date string')

	if (explicitTzPattern.test(trimmed)) {
		const normalized = trimmed.replace(spaceBetweenDateAndTimePattern, '$1T$2')
		const parsed = new Date(normalized)
		if (Number.isNaN(parsed.getTime()))
			throw new RangeError(`Invalid ISO date: ${date}`)
		return parsed
	}

	const match = plainDateTimePattern.exec(trimmed)
	if (match) {
		const year = Number(match[1])
		const month = Number(match[2])
		const day = Number(match[3])
		const hour = match[4] ? Number(match[4]) : 0
		const minute = match[5] ? Number(match[5]) : 0
		const second = match[6] ? Number(match[6]) : 0
		const ms = match[7] ? Number(match[7].slice(0, 3).padEnd(3, '0')) : 0
		return zonedPlainToDate(year, month, day, hour, minute, second, ms, blogConfig.timeZone)
	}

	throw new RangeError(`Unsupported date format: ${date}`)
}

const unitOrder: DateTimeUnit[] = ['year', 'month', 'day', 'hour', 'minute', 'second']

export function isSameUnit(date1: string, date2: string, unit: DateTimeUnit) {
	try {
		const p1 = getZonedParts(date1)
		const p2 = getZonedParts(date2)
		const end = unitOrder.indexOf(unit)
		for (let i = 0; i <= end; i++) {
			const key = unitOrder[i]!
			if (p1[key] !== p2[key])
				return false
		}
		return true
	}
	catch {
		return false
	}
}

/** 检查两个时间相对现在是否相差显著 */
export function isTimeDiffSignificant(
	date1?: string,
	date2?: string,
	/** 对于时间差的敏感程度，0~1 之间，1:不同则认为显著，>1:始终认为显著 */
	threshold = 0.6,
) {
	if (!date1 || !date2 || threshold <= 0)
		return false
	if (threshold > 1)
		return true
	try {
		const now = Date.now()
		const diff1 = now - toDate(date1).getTime()
		const diff2 = now - toDate(date2).getTime()
		return diff1 / diff2 < threshold || diff2 / diff1 < threshold
	}
	catch {
		return true
	}
}

const timeIntervals = [
	{ label: '世纪', threshold: 60 * 60 * 24 * 365.2422 * 100 },
	{ label: '年', threshold: 60 * 60 * 24 * 365.2422 },
	{ label: '个月', threshold: 60 * 60 * 24 * 30.44 },
	{ label: '天', threshold: 60 * 60 * 24 },
	{ label: '小时', threshold: 60 * 60 },
	{ label: '分', threshold: 60 },
	{ label: '秒', threshold: 1 },
]

export function timeElapse(date: string | Date, maxDepth = 2) {
	let timeString = ''
	let secRemained = Math.floor((Date.now() - toDate(date).getTime()) / 1000)
	for (const interval of timeIntervals) {
		const count = Math.floor(secRemained / interval.threshold)
		if (count <= 0)
			continue
		timeString += `${count}${interval.label}`
		secRemained -= count * interval.threshold
		if (--maxDepth <= 0)
			break
	}
	return timeString || '刚刚'
}

export function toInstantString(date: string | Date) {
	return toDate(date).toISOString()
}

export const dateTimeFormat = {
	date: {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	},
	monthDay: {
		month: '2-digit',
		day: '2-digit',
	},
	full: {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		weekday: 'long',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		timeZoneName: 'long',
	},
} satisfies Record<string, Intl.DateTimeFormatOptions>

export type dateTimeFormatOptions = keyof typeof dateTimeFormat | Intl.DateTimeFormatOptions

export function toZdtLocaleString(date: string | Date, format: dateTimeFormatOptions = 'full') {
	const d = toDate(date)
	const options = typeof format === 'string' ? dateTimeFormat[format] : format
	return new Intl.DateTimeFormat(undefined, {
		timeZone: blogConfig.timeZone,
		...options,
	}).format(d)
}
