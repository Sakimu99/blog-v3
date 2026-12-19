import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
	resolveShareImageUrl,
	SHARE_IMAGE_DEFAULT,
	toShareImagePath,
} from '~~/shared/utils/share-image'

const site = 'https://blog.sakimu.com/'
const shareDir = 'public/assets/share'
/** 微信/QQ 等抓取器对大图不友好，分享图需保持小体积 */
const maxShareBytes = 150 * 1024

describe('share-image', () => {
	it('maps local covers (with or without leading slash) to generated share images', () => {
		expect(toShareImagePath('assets/cover/cover-giscus-comment.png')).toBe('/assets/share/cover-giscus-comment.jpg')
		expect(toShareImagePath('/assets/cover/cover-jetbrains.png')).toBe('/assets/share/cover-jetbrains.jpg')
		expect(toShareImagePath('/assets/cover/foo.WEBP')).toBe('/assets/share/foo.jpg')
	})

	it('keeps non-cover and external images untouched', () => {
		expect(toShareImagePath('/assets/Yuki.webp')).toBe('/assets/Yuki.webp')
		expect(toShareImagePath('https://example.com/a.png')).toBe('https://example.com/a.png')
		expect(toShareImagePath('/assets/cover/nested/a.png')).toBe('/assets/cover/nested/a.png')
	})

	it('falls back to the default share image and always returns an absolute URL', () => {
		expect(toShareImagePath(undefined)).toBeUndefined()
		expect(resolveShareImageUrl(undefined, site)).toBe('https://blog.sakimu.com/assets/share/default.jpg')
		expect(resolveShareImageUrl('', site)).toBe(`${site.slice(0, -1)}${SHARE_IMAGE_DEFAULT}`)
		expect(resolveShareImageUrl('assets/cover/cover-10003.png', site)).toBe('https://blog.sakimu.com/assets/share/cover-10003.jpg')
		expect(resolveShareImageUrl('https://example.com/a.png', site)).toBe('https://example.com/a.png')
	})

	it('has a small generated share image for every cover, every published post and the default', () => {
		const covers = readdirSync('public/assets/cover')
		for (const cover of covers)
			expect(existsSync(join(shareDir, `${cover.replace(/\.[^.]+$/, '')}.jpg`)), `missing share image for ${cover}`).toBe(true)

		const postImages = new Set<string>()
		const walk = (dir: string) => {
			for (const entry of readdirSync(dir, { withFileTypes: true })) {
				const path = join(dir, entry.name)
				if (entry.isDirectory()) {
					walk(path)
				}
				else if (entry.name.endsWith('.md')) {
					const image = /^image:\s*(\S+)\s*$/m.exec(readFileSync(path, 'utf8'))?.[1]
					if (image)
						postImages.add(image)
				}
			}
		}
		walk('content/posts')
		for (const image of postImages) {
			const resolved = toShareImagePath(image)
			if (resolved?.startsWith('/assets/share/'))
				expect(existsSync(join('public', resolved)), `missing ${resolved} for post image ${image}`).toBe(true)
		}

		for (const file of readdirSync(shareDir))
			expect(statSync(join(shareDir, file)).size, `${file} too large`).toBeLessThanOrEqual(maxShareBytes)
		expect(existsSync(join('public', SHARE_IMAGE_DEFAULT))).toBe(true)
	})
})
