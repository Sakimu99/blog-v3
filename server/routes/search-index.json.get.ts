import { buildPublicSearchIndex } from '../utils/search-index'

export default defineEventHandler(async (event) => {
	const query = queryCollection(event, 'content')
		.where('stem', 'LIKE', 'posts/%')
		.where('hidden', '=', false)

	if (!import.meta.dev)
		query.where('draft', '=', false)

	const posts = await query
		.select('path', 'title', 'description', 'categories', 'tags', 'date', 'updated', 'draft', 'hidden')
		.all()

	const index = buildPublicSearchIndex(posts)
	setResponseHeader(event, 'Content-Type', 'application/json; charset=utf-8')
	return JSON.stringify(index)
})
