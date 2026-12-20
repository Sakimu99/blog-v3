import { aggregatePostStats } from '../utils/stats'

export default defineEventHandler(async (event) => {
	const query = queryCollection(event, 'content')
		.where('stem', 'LIKE', 'posts/%')
		.where('hidden', '=', false)

	if (!import.meta.dev)
		query.where('draft', '=', false)

	const posts = await query.all()
	return aggregatePostStats(posts)
})
