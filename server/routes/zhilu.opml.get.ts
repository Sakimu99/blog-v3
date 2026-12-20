import type { FeedEntry, FeedGroup } from '~/types/feed'
import XmlBuilder from 'fast-xml-builder'
import blogConfig, { myFeed } from '~~/blog.config'
import { toDate, toInstantString } from '~~/shared/utils/time'
import feeds from '~/feeds'
import { getSafeAbsoluteUrl } from '../utils/html'

const runtimeConfig = useRuntimeConfig()

const builder = new XmlBuilder({
	attributeNamePrefix: '$',
	format: true,
	ignoreAttributes: false,
})

/** OPML 2.0 head 的 dateCreated / dateModified 要求 RFC 822 日期格式。 */
function safeRfc822(date: string, fallback: string): string {
	try {
		return toDate(date).toUTCString()
	}
	catch {
		return toDate(fallback).toUTCString()
	}
}

function safeIsoDate(date: string | undefined, fallback: string): string {
	if (!date)
		return fallback
	try {
		return toInstantString(date)
	}
	catch {
		return fallback
	}
}

function mapEntry(item: FeedEntry, fallbackIso: string) {
	const xmlUrl = getSafeAbsoluteUrl(item.feed, blogConfig.url)
	if (!xmlUrl)
		return null
	const htmlUrl = getSafeAbsoluteUrl(item.link, blogConfig.url) ?? xmlUrl
	return {
		$text: item.title || item.sitenick || item.author,
		$type: 'rss',
		$xmlUrl: xmlUrl,
		$created: safeIsoDate(item.date, fallbackIso),
		$description: item.desc,
		$htmlUrl: htmlUrl,
	}
}

function flattenGroups(groups: FeedGroup[], fallbackIso: string) {
	return groups
		.flatMap(({ entries }) => entries.filter(({ feed }) => feed))
		.map(item => mapEntry(item, fallbackIso))
		.filter((entry): entry is NonNullable<typeof entry> => entry !== null)
}

export default defineEventHandler(async (_e) => {
	const fallbackIso = runtimeConfig.public.buildTime
	const myOutline = mapEntry(myFeed, fallbackIso)
	const outlines = [
		...(myOutline ? [myOutline] : []),
		...flattenGroups(feeds, fallbackIso),
	]

	const latestEntryIso = outlines
		.map(item => item.$created)
		.sort()
		.at(-1) ?? fallbackIso

	const opml = {
		$version: '2.0',
		head: {
			title: `${blogConfig.title}的友链订阅`,
			dateCreated: safeRfc822(blogConfig.timeEstablished, fallbackIso),
			dateModified: safeRfc822(latestEntryIso, fallbackIso),
			ownerName: blogConfig.author.name,
			ownerEmail: blogConfig.author.email,
			ownerId: blogConfig.author.homepage,
			docs: 'https://opml.org/spec2.opml',
		},
		body: { outline: outlines },
	}

	return builder.build({
		'?xml': { $version: '1.0', $encoding: 'UTF-8' },
		opml,
	})
})
