<script setup lang="ts">
import { selectRelatedPosts } from '~~/shared/utils/related-posts'

const props = defineProps<{
	currentPath: string
	categories?: string[]
	tags?: string[]
}>()

const { data: related } = await useAsyncData(
	`related-${props.currentPath}`,
	async () => {
		const query = queryCollection('content')
			.where('stem', 'LIKE', 'posts/%')
			.where('hidden', '=', false)

		if (!import.meta.dev)
			query.where('draft', '=', false)

		const candidates = await query
			.select('categories', 'date', 'description', 'draft', 'hidden', 'path', 'published', 'tags', 'title', 'type', 'updated')
			.all()

		return selectRelatedPosts(
			{
				path: props.currentPath,
				categories: props.categories,
				tags: props.tags,
			},
			candidates,
			{
				limit: 3,
				includeDrafts: import.meta.dev,
			},
		)
	},
	{ default: () => [] },
)
</script>

<template>
<section v-if="related.length" class="related-posts" aria-labelledby="related-posts-heading">
	<h2 id="related-posts-heading" class="related-heading text-creative">
		<Icon name="tabler:sparkles" aria-hidden="true" />
		<span>相关阅读</span>
	</h2>

	<ul class="related-grid">
		<li v-for="item in related" :key="item.post.path" class="related-item">
			<UtilLink :to="item.post.path" class="related-card card">
				<h3 class="related-title" :class="getPostTypeClassName(item.post.type)">
					{{ item.post.title }}
				</h3>

				<p v-if="item.post.description" class="related-desc">
					{{ item.post.description }}
				</p>

				<div class="related-meta">
					<UtilDate v-if="item.post.date" :date="item.post.date" icon="tabler:calendar" />
					<span v-if="item.sharedTags[0]" class="related-badge">
						#{{ item.sharedTags[0] }}
					</span>
					<span v-else-if="item.sharedCategories[0] || item.post.categories?.[0]" class="related-badge">
						{{ item.sharedCategories[0] || item.post.categories?.[0] }}
					</span>
				</div>
			</UtilLink>
		</li>
	</ul>
</section>
</template>

<style lang="scss" scoped>
.related-posts {
	contain: layout;
	margin: 2rem 0.5rem;
}

.related-heading {
	display: flex;
	align-items: center;
	gap: 0.45rem;
	margin-bottom: 0.75rem;
	font-size: 1.05rem;
	color: var(--c-text);

	> .iconify {
		color: var(--c-primary);
	}
}

.related-grid {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
	gap: 0.75rem;
}

.related-item {
	min-width: 0;
}

.related-card {
	display: flex;
	flex-direction: column;
	gap: 0.45rem;
	min-width: 0;
	height: 100%;
	padding: 0.9rem 1rem;
	border: 1px solid var(--c-border);
	border-radius: 0.85rem;
	background-color: var(--c-reading-card);
	color: var(--c-text);
	transition: border-color 0.2s, transform 0.2s, box-shadow 0.2s;

	&:hover {
		border-color: var(--c-primary);
		box-shadow: var(--box-shadow-2);
		transform: translateY(-2px);

		> .related-title {
			color: var(--c-primary);
		}
	}
}

.related-title {
	font-size: 0.98rem;
	line-height: 1.45;
	color: var(--c-text);
	overflow-wrap: anywhere;
	transition: color 0.2s;
}

.related-desc {
	display: -webkit-box;
	overflow: hidden;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	font-size: 0.84rem;
	line-height: 1.5;
	color: var(--c-text-2);
}

.related-meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.35rem 0.6rem;
	margin-top: auto;
	padding-top: 0.35rem;
	font-size: 0.78rem;
	color: var(--c-text-2);
}

.related-badge {
	overflow: hidden;
	max-width: 100%;
	padding: 0.12em 0.55em;
	border-radius: 999px;
	background-color: var(--c-primary-soft);
	color: var(--c-primary);
	text-overflow: ellipsis;
	white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
	.related-card:hover {
		transform: none;
	}
}

@media print {
	.related-posts {
		display: none;
	}
}
</style>
