import { describe, expect, it } from 'vitest'
import { getDomain, getDomainType, getMainDomain, getSafeLink, isExtLink, isHttpLink, mergeExternalRel } from '~~/shared/utils/link'

describe('安全链接', () => {
	it.each([
		['/archive', '/archive'],
		['article/intro', 'article/intro'],
		['#comments', '#comments'],
	])('保留安全站内链接 %s', (input, expected) => {
		expect(getSafeLink(input)).toBe(expected)
	})

	it('保留 HTTP(S) 外链', () => {
		expect(getSafeLink('https://example.com/article')).toBe('https://example.com/article')
		expect(isHttpLink('http://example.com')).toBe(true)
		expect(isExtLink('https://example.com')).toBe(true)
	})

	it.each([
		'javascript:alert(1)',
		'JaVaScRiPt:alert(1)',
		'data:text/html,<script>alert(1)</script>',
		'vbscript:msgbox(1)',
		'file:///etc/passwd',
		'//example.com',
		`${String.fromCharCode(0)}https://example.com`,
	])('拒绝危险链接 %s', (input) => {
		expect(getSafeLink(input)).toBeUndefined()
		expect(isExtLink(input)).toBe(false)
	})
})

describe('域名解析', () => {
	it('从完整 URL、协议相对 URL 与裸域名提取主机名', () => {
		expect(getDomain('https://blog.sakimu.com:443/2026/post?a=1')).toBe('blog.sakimu.com')
		expect(getDomain('//cdn.example.org/img.png')).toBe('cdn.example.org')
		expect(getDomain('Blog.Sakimu.com/archive')).toBe('blog.sakimu.com')
		expect(getDomain('/archive')).toBe('/archive')
	})

	it('解析常规域名与二级公共后缀', () => {
		expect(getMainDomain('https://blog.sakimu.com/')).toBe('sakimu.com')
		expect(getMainDomain('https://www.luogu.com.cn/paste/1')).toBe('luogu.com.cn')
		expect(getMainDomain('https://sub.example.co.uk/a')).toBe('example.co.uk')
		expect(getMainDomain('https://q2.qlogo.cn/headimg')).toBe('qlogo.cn')
		expect(getMainDomain('http://127.0.0.1:3000/test')).toBe('127.0.0.1')
	})

	it('按 useIcann 区分托管平台私有后缀与 ICANN 主域', () => {
		expect(getMainDomain('https://foo.github.io/blog')).toBe('foo.github.io')
		expect(getMainDomain('https://foo.github.io/blog', true)).toBe('github.io')
		expect(getDomainType(getMainDomain('https://blog-v3.pages.dev/', true))).toBe('Cloudflare 域名')
		expect(getMainDomain('https://a.vercel.app/')).toBe('a.vercel.app')
		expect(getMainDomain('https://a.vercel.app/', true)).toBe('vercel.app')
	})

	it('合并外部链接 rel 时保留原有 token 且始终包含 noopener noreferrer', () => {
		expect(mergeExternalRel()).toBe('noopener noreferrer')
		expect(mergeExternalRel('nofollow')).toBe('nofollow noopener noreferrer')
		expect(mergeExternalRel('nofollow noopener')).toBe('nofollow noopener noreferrer')
	})
})
