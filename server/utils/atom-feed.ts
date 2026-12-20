import type { ContentCollectionItem } from '@nuxt/content'
import blogConfig from '~~/blog.config'
import { toShareImagePath } from '~~/shared/utils/share-image'
import { toInstantString } from '~~/shared/utils/time'
import { escapeHtml, getSafeAbsoluteUrl } from './html'

type FeedPost = Pick<ContentCollectionItem, 'description' | 'image' | 'path' | 'title'>

/** 将日期规范化为 RFC 4287 ISO 时间戳；格式非法时返回 undefined 以便调用方回退到有效时间。 */
export function formatAtomIsoDate(date?: string, onError?: (invalid: string) => void): string | undefined {
	if (!date)
		return undefined
	try {
		return toInstantString(date)
	}
	catch {
		onError?.(date)
		return undefined
	}
}

export function getBlogUrl(path?: string) {
	return getSafeAbsoluteUrl(path, blogConfig.url) ?? blogConfig.url
}

export function renderAtomContent(post: FeedPost) {
	// 封面原图常为 1MB+ PNG，Feed 中使用同款 1200×630 JPEG 分享图（9~70KB）
	const image = getSafeAbsoluteUrl(toShareImagePath(post.image), blogConfig.url)
	return [
		image && `<img src="${escapeHtml(image)}" alt="${escapeHtml(post.title)}" />`,
		post.description && `<p>${escapeHtml(post.description)}</p>`,
		`<a class="view-full" href="${escapeHtml(getBlogUrl(post.path))}" target="_blank" rel="noopener noreferrer">点击查看全文</a>`,
	].filter(Boolean).join(' ')
}
