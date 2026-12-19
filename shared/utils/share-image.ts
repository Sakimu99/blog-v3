/** 社交分享图尺寸（Open Graph 推荐 1.91:1） */
export const SHARE_IMAGE_WIDTH = 1200
export const SHARE_IMAGE_HEIGHT = 630

export const SHARE_IMAGE_DEFAULT_NAME = 'default'
export const SHARE_IMAGE_DIR = '/assets/share/'

const coverPathRegex = /^\/?assets\/cover\/([^/?#]+)\.(?:png|jpe?g|webp)$/i

/** 站点默认分享图（站内绝对路径） */
export const SHARE_IMAGE_DEFAULT = `${SHARE_IMAGE_DIR}${SHARE_IMAGE_DEFAULT_NAME}.jpg`

/**
 * 文章 frontmatter 的 image 同时存在 `assets/...` 与 `/assets/...` 两种写法。
 * 站内封面映射到体积小得多的预生成分享图（见 scripts/generate-share-images.ts），
 * 其余（站外链接、其他目录）保持原样；未设置时返回 undefined。
 */
export function toShareImagePath(image?: string | null): string | undefined {
	if (!image)
		return undefined
	const match = coverPathRegex.exec(image)
	return match ? `${SHARE_IMAGE_DIR}${match[1]}.jpg` : image
}

/** 返回可直接用于 og:image / schema.org 的绝对 URL；无封面时回退到站点默认分享图。 */
export function resolveShareImageUrl(image: string | null | undefined, siteUrl: string): string {
	return new URL(toShareImagePath(image) ?? SHARE_IMAGE_DEFAULT, siteUrl).href
}
