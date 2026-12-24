import { describe, expect, it } from 'vitest'
import { flattenTocIds, resolveActiveTocHeading } from '~~/shared/utils/toc-spy'

describe('toc scrollspy resolver', () => {
	it('flattens nested TOC trees in DFS order while deduplicating and skipping blanks', () => {
		const ids = flattenTocIds([
			{
				id: 'intro',
				children: [
					{ id: 'setup' },
					{ id: 'intro' },
					{ id: '  ' },
				],
			},
			{
				id: 'deploy',
				children: [{ id: 'verify' }],
			},
		])
		expect(ids).toEqual(['intro', 'setup', 'deploy', 'verify'])
		expect(flattenTocIds(undefined)).toEqual([])
	})

	it('resolves the active heading from viewport-relative positions and bottom-of-page clamp', () => {
		const positions = [
			{ id: 'sec-1', top: -240 },
			{ id: 'sec-2', top: 40 },
			{ id: 'sec-3', top: 420 },
			{ id: 'sec-4', top: 760 },
		]

		expect(resolveActiveTocHeading(positions, { activationOffset: 96 })).toBe('sec-2')

		// Before scrolling past first heading
		expect(resolveActiveTocHeading([
			{ id: 'sec-1', top: 180 },
			{ id: 'sec-2', top: 520 },
		], { activationOffset: 96 })).toBeUndefined()

		// At bottom of page: highlights the last heading visible inside viewport
		expect(resolveActiveTocHeading(positions, { activationOffset: 96, viewportHeight: 800, atBottom: true })).toBe('sec-4')

		// Handles empty or non-finite values safely
		expect(resolveActiveTocHeading([])).toBeUndefined()
		expect(resolveActiveTocHeading([{ id: 'bad', top: Number.NaN }])).toBeUndefined()
	})
})
