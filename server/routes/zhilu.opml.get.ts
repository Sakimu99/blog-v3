import XmlBuilder from 'fast-xml-builder'
import blogConfig, { myFeed } from '~~/blog.config'
import feeds from '~/feeds'
import { flattenOpmlGroups, mapOpmlEntry, safeRfc822 } from '../utils/opml'

const runtimeConfig = useRuntimeConfig()

const builder = new XmlBuilder({
	attributeNamePrefix: '$',
	format: true,
	ignoreAttributes: false,
})

export default defineEventHandler(async (event) => {
	const fallbackIso = runtimeConfig.public.buildTime
	const myOutline = mapOpmlEntry(myFeed, blogConfig.url, fallbackIso)
	const outlines = [
		...(myOutline ? [myOutline] : []),
		...flattenOpmlGroups(feeds, blogConfig.url, fallbackIso),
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

	setResponseHeader(event, 'Content-Type', 'text/x-opml; charset=utf-8')
	return builder.build({
		'?xml': { $version: '1.0', $encoding: 'UTF-8' },
		opml,
	})
})
