import { describe, expect, it } from 'vitest'
import { hasKatexContent } from '~~/shared/utils/content'

describe('hasKatexContent', () => {
	it('returns true when minimark tree contains a katex or math class', () => {
		expect(hasKatexContent({
			type: 'minimark',
			value: [
				['p', {}, 'plain text ', ['span', { class: 'katex' }, 'x^2']],
			],
		})).toBe(true)

		expect(hasKatexContent({
			type: 'minimark',
			value: [
				['div', { className: ['math', 'math-display'] }, ['span', {}, 'E=mc^2']],
			],
		})).toBe(true)
	})

	it('returns false for regular articles without math nodes', () => {
		expect(hasKatexContent({
			type: 'minimark',
			value: [
				['h2', { id: 'intro' }, 'Intro'],
				['p', {}, 'Just text mentioning katex in prose.'],
				['pre', { class: 'language-ts' }, 'const x = 1'],
			],
		})).toBe(false)

		expect(hasKatexContent(null)).toBe(false)
		expect(hasKatexContent({})).toBe(false)
	})
})
