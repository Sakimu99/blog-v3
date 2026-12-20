import { pascalCase } from 'es-toolkit/string'
import XmlBuilder from 'fast-xml-builder'
import blogConfig from '~~/blog.config'
import packageJson from '~~/package.json'
import { getZonedParts } from '~~/shared/utils/time'
import { formatAtomIsoDate, getBlogUrl, renderAtomContent } from '../utils/atom-feed'

const runtimeConfig = useRuntimeConfig()

const builder = new XmlBuilder({
	attributeNamePrefix: '$',
	cdataPropName: '$',
	format: true,
	ignoreAttributes: false,
	textNodeName: '_',
})

function formatIsoDate(date?: string) {
	return formatAtomIsoDate(date, invalid => console.error('Invalid date format', invalid))
}

export default defineEventHandler(async (event) => {
	const query = queryCollection(event, 'content')
		.where('stem', 'LIKE', 'posts/%')
		.where('hidden', '=', false)

	if (!import.meta.dev)
		query.where('draft', '=', false)

	const posts = await query
		.order('updated', 'DESC')
		.limit(blogConfig.feed.limit)
		.all()

	const entries = posts.map((post) => {
		const published = formatIsoDate(post.published ?? post.date)
		const updated = formatIsoDate(post.updated) ?? published ?? runtimeConfig.public.buildTime
		return {
			id: getBlogUrl(post.path),
			title: post.title ?? '',
			updated,
			author: { name: post.author || blogConfig.author.name },
			content: {
				$type: 'html',
				$: renderAtomContent(post),
			},
			link: { $href: getBlogUrl(post.path), $rel: 'alternate', $type: 'text/html' },
			summary: post.description,
			category: { $term: post.categories?.[0] },
			published,
		}
	})

	// Feed 级 updated 取最新文章时间，避免无内容改动时仅因重新构建导致订阅源时间抖动
	const feedUpdated = entries
		.map(entry => entry.updated)
		.filter((v): v is string => Boolean(v))
		.sort()
		.at(-1) ?? runtimeConfig.public.buildTime

	const feed = {
		'$xmlns': 'http://www.w3.org/2005/Atom',
		'$xml:lang': blogConfig.language,
		'id': blogConfig.url,
		'title': blogConfig.title,
		'updated': feedUpdated,
		'description': blogConfig.description, // atom.xsl 与 RSS 2.0 兼容
		'author': {
			name: blogConfig.author.name,
			email: blogConfig.author.email,
			uri: blogConfig.author.homepage,
		},
		'link': [
			{ $href: getBlogUrl('atom.xml'), $rel: 'self', $type: 'application/atom+xml' },
			{ $href: blogConfig.url, $rel: 'alternate', $type: 'text/html' },
		],
		'language': blogConfig.language, // atom.xsl 与 RSS 2.0 兼容
		'generator': {
			$uri: 'https://github.com/L33Z22L11/blog-v3',
			$version: packageJson.version,
			_: pascalCase(packageJson.name),
		},
		'icon': blogConfig.favicon,
		'logo': blogConfig.author.avatar, // Ratio should be 2:1
		'rights': `© ${getZonedParts(new Date()).year.toString()} ${blogConfig.author.name}`,
		'subtitle': blogConfig.subtitle || blogConfig.description,
		'entry': entries,
	}

	setResponseHeader(event, 'Content-Type', 'application/atom+xml; charset=utf-8')
	return builder.build({
		'?xml': { $version: '1.0', $encoding: 'UTF-8' },
		'?xml-stylesheet': blogConfig.feed.enableStyle ? { $type: 'text/xsl', $href: '/assets/atom.xsl' } : undefined,
		feed,
	})
})
