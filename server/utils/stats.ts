import { getZonedParts } from '~~/shared/utils/time'

export interface StatsEntry {
	posts: number
	words: number
}

export interface CategoryEntry {
	name: string
	posts: number
	children?: CategoryEntry[]
}

export interface StatsPostInput {
	path: string
	date?: string
	categories?: unknown[]
	tags?: unknown[]
	readingTime?: { words?: number }
}

export interface AggregatedStats {
	total: StatsEntry
	annual: Record<number, StatsEntry>
	categories: CategoryEntry[]
	tags: string[]
}

export function aggregatePostStats(
	posts: StatsPostInput[],
	warn: (message: string, ...args: unknown[]) => void = console.warn,
): AggregatedStats {
	const stats: AggregatedStats = {
		total: { posts: 0, words: 0 },
		annual: {},
		categories: [],
		tags: [],
	}

	const existedPath = new Set<string>()

	const findOrCreateCategory = (
		name: string,
		tree: CategoryEntry[],
	): CategoryEntry => {
		let category = tree.find(entry => entry.name === name)
		if (!category) {
			category = { name, posts: 0 }
			tree.push(category)
		}
		return category
	}

	for (const post of posts) {
		// 重复路径检测
		if (existedPath.has(post.path))
			warn('文章存在重复路径', post.path)
		existedPath.add(post.path)

		const words = post.readingTime?.words ?? 0
		stats.total.posts++
		stats.total.words += words

		try {
			const year = getZonedParts(post.date || '').year
			if (!stats.annual[year])
				stats.annual[year] = { posts: 0, words: 0 }

			stats.annual[year].posts++
			stats.annual[year].words += words
		}
		catch (e) {
			warn(`${post.path} 文章日期${post.date ? '格式错误' : '为空'}: ${e}`)
		}

		const categories = post.categories || []
		let currentLevel = stats.categories

		for (const [index, categoryName] of categories.entries()) {
			if (typeof categoryName !== 'string')
				continue

			const category = findOrCreateCategory(categoryName, currentLevel)
			category.posts++

			if (index < categories.length - 1) {
				if (!category.children)
					category.children = []
				currentLevel = category.children
			}
		}

		const tags = post.tags || []
		for (const tag of tags) {
			if (typeof tag === 'string' && !stats.tags.includes(tag))
				stats.tags.push(tag)
		}
	}

	return stats
}
