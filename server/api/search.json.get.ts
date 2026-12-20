export default defineEventHandler(async (event) => {
	const query = queryCollectionSearchSections(event, 'content', {
		ignoredTags: ['pre'],
	}).where('hidden', '=', false)

	if (!import.meta.dev)
		query.where('draft', '=', false)

	return await query
})
