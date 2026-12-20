import { describe, expect, it } from 'vitest'
import { formatAtomIsoDate, getBlogUrl, renderAtomContent } from '~~/server/utils/atom-feed'

describe('atom Feed 内容', () => {
	it('转义文章元数据并保留程序生成的 HTML', () => {
		const content = renderAtomContent({
			description: '</p><script>alert(1)</script>',
			image: 'https://images.example/cover.png?title="test"',
			path: '/article',
			title: '<文章>',
		})

		expect(content).toContain('&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;')
		expect(content).toContain('alt="&lt;文章&gt;"')
		expect(content).toContain('rel="noopener noreferrer"')
		expect(content).not.toContain('<script>')
	})

	it('不将危险图片地址写入 Feed HTML', () => {
		const content = renderAtomContent({
			image: 'data:text/html,<script>alert(1)</script>',
			path: '/article',
			title: '文章',
		})

		expect(content).not.toContain('<img')
		expect(getBlogUrl('javascript:alert(1)')).toBe('https://blog.sakimu.com/')
	})

	it('将站内 PNG 封面映射为压缩后的分享图，并转义 CDATA 结束符', () => {
		const content = renderAtomContent({
			description: '包含 ]]> 片段',
			image: 'assets/cover/cover-weixin-hermes-bot.png',
			path: '/2026/10004-weixin-hermes-bot',
			title: '标题 ]]> 测试',
		})

		expect(content).toContain('https://blog.sakimu.com/assets/share/cover-weixin-hermes-bot.jpg')
		expect(content).not.toContain('/assets/cover/')
		expect(content).not.toContain(']]>')
	})

	it('将合法日期规范化为 ISO 时间，并在格式非法时返回 undefined 以触发回退', () => {
		const invalidDates: string[] = []
		expect(formatAtomIsoDate('2026-08-01 10:30:00')).toBe('2026-08-01T02:30:00.000Z')
		expect(formatAtomIsoDate('')).toBeUndefined()
		expect(formatAtomIsoDate(undefined)).toBeUndefined()
		expect(formatAtomIsoDate('not-a-date', raw => invalidDates.push(raw))).toBeUndefined()
		expect(invalidDates).toEqual(['not-a-date'])
	})
})
