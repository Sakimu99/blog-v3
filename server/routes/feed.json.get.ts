import blogConfig from '~~/blog.config'
import { buildJsonFeed } from '../utils/json-feed'

const runtimeConfig = useRuntimeConfig()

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

	const feed = buildJsonFeed(posts, {
		buildTime: runtimeConfig.public.buildTime,
		onInvalidDate: invalid => console.error('Invalid date format', invalid),
	})

	setResponseHeader(event, 'Content-Type', 'application/feed+json; charset=utf-8')
	return JSON.stringify(feed, null, 2)
})
