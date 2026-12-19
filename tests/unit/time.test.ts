import { describe, expect, it } from 'vitest'
import {
	getZonedParts,
	isSameUnit,
	isTimeDiffSignificant,
	timeElapse,
	toDate,
	toInstantString,
	toZdtLocaleString,
} from '~~/shared/utils/time'

describe('time utils', () => {
	it('parses plain dates and datetimes in Asia/Shanghai', () => {
		expect(toInstantString('2026-08-02 02:30:00')).toBe('2026-08-01T18:30:00.000Z')
		expect(toInstantString('2026-05-05')).toBe('2026-05-04T16:00:00.000Z')
		expect(toInstantString('2026-08-02T02:30:00.500')).toBe('2026-08-01T18:30:00.500Z')
	})

	it('parses ISO strings with Z, offset, or Temporal timezone brackets', () => {
		expect(toInstantString('2026-08-01T18:30:00.000Z')).toBe('2026-08-01T18:30:00.000Z')
		expect(toInstantString('2026-08-02T02:30:00+08:00')).toBe('2026-08-01T18:30:00.000Z')
		expect(toInstantString('2026-08-02T02:30:00+08:00[Asia/Shanghai]')).toBe('2026-08-01T18:30:00.000Z')
	})

	it('rejects empty, malformed, and impossible calendar dates', () => {
		expect(() => toDate('')).toThrow()
		expect(() => toDate('not-a-date')).toThrow()
		expect(() => toDate('2026-02-30')).toThrow()
		expect(() => toDate('2026-13-01')).toThrow()
		expect(() => toDate(new Date('invalid'))).toThrow()
	})

	it('extracts zoned parts accurately across midnight boundaries', () => {
		expect(getZonedParts('2026-08-01T18:30:05.000Z', 'Asia/Shanghai')).toEqual({
			year: 2026,
			month: 8,
			day: 2,
			hour: 2,
			minute: 30,
			second: 5,
		})
		expect(getZonedParts('2026-08-01T16:00:00.000Z', 'Asia/Shanghai').hour).toBe(0)
	})

	it('compares units, significance, elapsed time and locale strings', () => {
		expect(isSameUnit('2026-08-02 01:00:00', '2026-08-02 23:59:59', 'day')).toBe(true)
		expect(isSameUnit('2026-08-02 01:00:00', '2026-08-03 01:00:00', 'day')).toBe(false)
		expect(isSameUnit('2026-08-02 01:00:00', '2026-08-03 01:00:00', 'month')).toBe(true)

		expect(isTimeDiffSignificant('2020-01-01', '2020-01-01', 0.6)).toBe(false)
		expect(isTimeDiffSignificant('2020-01-01', '2026-01-01', 0.6)).toBe(true)
		expect(isTimeDiffSignificant(undefined, '2026-01-01')).toBe(false)

		const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000 - 3 * 60 * 60 * 1000)
		expect(timeElapse(twoDaysAgo, 2)).toBe('2天3小时')
		expect(timeElapse(new Date())).toBe('刚刚')

		const formatted = toZdtLocaleString('2026-08-02 02:30:00', 'date')
		expect(formatted).toContain('2026')
		expect(formatted).toContain('08')
		expect(formatted).toContain('02')
	})
})
