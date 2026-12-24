<script setup lang="ts">
import type { AdjacentPostCandidate } from '~~/shared/utils/reading-meta'
import { selectAdjacentPosts } from '~~/shared/utils/reading-meta'

const route = useRoute()

const { data: adjacent } = await useAsyncData(
	`surround-${route.path}`,
	async () => {
		const query = queryCollection('content')
			.where('stem', 'LIKE', 'posts/%')
			.where('hidden', '=', false)

		if (!import.meta.dev)
			query.where('draft', '=', false)

		const candidates = await query
			.select('date', 'draft', 'hidden', 'path', 'published', 'stem', 'title', 'type')
			.all()

		return selectAdjacentPosts(route.path, candidates, { includeDrafts: import.meta.dev })
	},
	{ default: () => ({ newer: null, older: null }) },
)

const newer = computed(() => adjacent.value?.newer ?? null)
const older = computed(() => adjacent.value?.older ?? null)

const [DefineTemplate, ReuseTemplate] = createReusableTemplate<{
	post: AdjacentPostCandidate | null
	kicker: string
	icon: string
	fallbackIcon: string
	fallbackText: string
	alignEnd?: boolean
}>({ inheritAttrs: false })
</script>

<template>
<DefineTemplate v-slot="{ post, kicker, icon, fallbackIcon, fallbackText, alignEnd }">
	<UtilLink :to="post?.path" class="surround-link" :align-end>
		<Icon :class="{ 'rtl-flip': post }" :name="post ? icon : fallbackIcon" aria-hidden="true" />
		<div class="surround-text">
			<span class="kicker">{{ kicker }}</span>
			<strong class="title" :class="getPostTypeClassName(post?.type)">
				{{ post?.title || fallbackText }}
			</strong>
			<UtilDate v-if="post?.date" class="date" :date="post.date" />
		</div>
	</UtilLink>
</DefineTemplate>

<nav v-if="older || newer" class="surround-post" aria-label="文章上下篇导航" dir="ltr">
	<ReuseTemplate
		:post="newer"
		kicker="下一篇"
		icon="zi:solar-rewind-back-bold-duotone"
		fallback-icon="line-md:coffee-twotone-loop"
		fallback-text="新故事即将发生"
	/>
	<ReuseTemplate
		:post="older"
		kicker="上一篇"
		icon="zi:solar-rewind-forward-bold-duotone"
		fallback-icon="line-md:construction-twotone"
		fallback-text="已抵达博客尽头"
		align-end
	/>
</nav>
</template>

<style lang="scss" scoped>
.surround-post {
	contain: layout;
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
	gap: 0.85rem;
	margin: 2rem 0.5rem;
}

.surround-link {
	display: flex;
	align-items: center;
	gap: 0.65em;
	min-width: 0;
	padding: 0.85rem 1rem;
	border: 1px solid var(--c-border);
	border-radius: 0.85rem;
	background-color: var(--c-reading-card);
	transition: color 0.2s, border-color 0.2s, box-shadow 0.2s;

	&:not([href]) {
		opacity: 0.5;
		user-select: none;
	}

	&[align-end] {
		flex-direction: row-reverse;
		text-align: end;
	}

	> .surround-text {
		min-width: 0;
		text-wrap: balance;

		> .kicker {
			display: block;
			margin-bottom: 0.15rem;
			font-size: 0.75rem;
			color: var(--c-text-2);
		}

		> .title {
			display: block;
			overflow-wrap: anywhere;
		}

		> .date {
			display: block;
			margin-top: 0.2rem;
			opacity: 0.65;
			font-size: 0.78rem;
		}
	}

	> .iconify {
		opacity: 0.55;
		font-size: 1.75rem;
		transition: opacity 0.2s, transform 0.2s;
	}

	&[href]:hover {
		border-color: var(--c-primary);
		box-shadow: var(--box-shadow-2);
		color: var(--c-primary);

		> .iconify {
			opacity: 0.85;
			transform: scale(1.1);
		}
	}
}

@media (prefers-reduced-motion: reduce) {
	.surround-link[href]:hover > .iconify {
		transform: none;
	}
}
</style>
