import blogConfig from '~~/blog.config'
import { toShareImagePath } from '~~/shared/utils/share-image'
import { formatAtomIsoDate, getBlogUrl, renderAtomContent } from './atom-feed'
import { getSafeAbsoluteUrl } from './html'

export const jsonFeedVersion = 'https://jsonfeed.org/version/1.1'

export interface JsonFeedAuthor {
	name: string
	url?: string
	avatar?: string
}

export interface JsonFeedItem {
	id: string
	url: string
	title: string
	content_html: string
	summary?: string
	image?: string
	date_published?: string
	date_modified: string
	authors: JsonFeedAuthor[]
	tags?: string[]
}

export interface JsonFeedDocument {
	version: typeof jsonFeedVersion
	title: string
	home_page_url: string
	feed_url: string
	description?: string
	icon?: string
	favicon?: string
	language?: string
	authors: JsonFeedAuthor[]
	items: JsonFeedItem[]
}

export interface JsonFeedPostInput {
	path?: string
	title?: string
	description?: string
	image?: string
	author?: string
	date?: string
	published?: string
	updated?: string
	categories?: string[]
	tags?: string[]
}

export interface BuildJsonFeedOptions {
	buildTime: string
	onInvalidDate?: (invalid: string) => void
}

function collectFeedTags(categories?: string[], tags?: string[]): string[] | undefined {
	const result: string[] = []
	const seen = new Set<string>()
	for (const list of [categories, tags]) {
		if (!Array.isArray(list))
			continue
		for (const raw of list) {
			if (typeof raw !== 'string')
				continue
			const trimmed = raw.trim()
			if (!trimmed || trimmed === blogConfig.defaultCategory)
				continue
			const key = trimmed.toLowerCase()
			if (seen.has(key))
				continue
			seen.add(key)
			result.push(trimmed)
		}
	}
	return result.length > 0 ? result : undefined
}

function buildAuthor(name: string, includeDefaultLinks: boolean): JsonFeedAuthor {
	const author: JsonFeedAuthor = { name }
	if (includeDefaultLinks) {
		const url = getSafeAbsoluteUrl(blogConfig.author.homepage, blogConfig.url)
		const avatar = getSafeAbsoluteUrl(blogConfig.author.avatar, blogConfig.url)
		if (url)
			author.url = url
		if (avatar)
			author.avatar = avatar
	}
	return author
}

/** 按 JSON Feed 1.1 规范构建订阅源对象，复用安全 URL、分享图与 RFC 3339 时间规范化逻辑。 */
export function buildJsonFeed(posts: readonly JsonFeedPostInput[], options: BuildJsonFeedOptions): JsonFeedDocument {
	const defaultAuthor = buildAuthor(blogConfig.author.name, true)
	const icon = getSafeAbsoluteUrl(blogConfig.favicon, blogConfig.url)

	const items: JsonFeedItem[] = posts.map((post) => {
		const itemUrl = getBlogUrl(post.path)
		const published = formatAtomIsoDate(post.published ?? post.date, options.onInvalidDate)
		const modified = formatAtomIsoDate(post.updated, options.onInvalidDate) ?? published ?? options.buildTime
		const image = getSafeAbsoluteUrl(toShareImagePath(post.image), blogConfig.url)
		const tags = collectFeedTags(post.categories, post.tags)
		const customAuthor = post.author?.trim()
		const authors = [
			customAuthor && customAuthor !== blogConfig.author.name
				? buildAuthor(customAuthor, false)
				: defaultAuthor,
		]

		const item: JsonFeedItem = {
			id: itemUrl,
			url: itemUrl,
			title: post.title ?? '',
			content_html: renderAtomContent(post),
			date_modified: modified,
			authors,
		}
		if (post.description)
			item.summary = post.description
		if (image)
			item.image = image
		if (published)
			item.date_published = published
		if (tags)
			item.tags = tags
		return item
	})

	const feed: JsonFeedDocument = {
		version: jsonFeedVersion,
		title: blogConfig.title,
		home_page_url: blogConfig.url,
		feed_url: getBlogUrl('feed.json'),
		description: blogConfig.description || undefined,
		language: blogConfig.language,
		authors: [defaultAuthor],
		items,
	}
	if (icon) {
		feed.icon = icon
		feed.favicon = icon
	}
	return feed
}
