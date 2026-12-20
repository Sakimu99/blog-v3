import type { FeedEntry, FeedGroup } from '~/types/feed'
import { toDate, toInstantString } from '~~/shared/utils/time'
import { getSafeAbsoluteUrl } from './html'

export interface OpmlOutlineEntry {
	$text: string
	$type: 'rss'
	$xmlUrl: string
	$created: string
	$description: string
	$htmlUrl: string
}

/** OPML 2.0 head 的 dateCreated / dateModified 要求 RFC 822 日期格式。 */
export function safeRfc822(date: string, fallback: string): string {
	try {
		return toDate(date).toUTCString()
	}
	catch {
		return toDate(fallback).toUTCString()
	}
}

export function safeIsoDate(date: string | undefined, fallback: string): string {
	if (!date)
		return fallback
	try {
		return toInstantString(date)
	}
	catch {
		return fallback
	}
}

export function mapOpmlEntry(
	item: FeedEntry,
	siteUrl: string,
	fallbackIso: string,
): OpmlOutlineEntry | null {
	const xmlUrl = getSafeAbsoluteUrl(item.feed, siteUrl)
	if (!xmlUrl)
		return null
	const htmlUrl = getSafeAbsoluteUrl(item.link, siteUrl) ?? xmlUrl
	return {
		$text: item.title || item.sitenick || item.author,
		$type: 'rss',
		$xmlUrl: xmlUrl,
		$created: safeIsoDate(item.date, fallbackIso),
		$description: item.desc,
		$htmlUrl: htmlUrl,
	}
}

export function flattenOpmlGroups(
	groups: FeedGroup[],
	siteUrl: string,
	fallbackIso: string,
): OpmlOutlineEntry[] {
	return groups
		.flatMap(({ entries }) => entries.filter(({ feed }) => feed))
		.map(item => mapOpmlEntry(item, siteUrl, fallbackIso))
		.filter((entry): entry is OpmlOutlineEntry => entry !== null)
}
