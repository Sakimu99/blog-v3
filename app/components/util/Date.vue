<script setup lang="ts">
const props = withDefaults(defineProps<{
	icon?: string
	date?: string | Date
	format?: dateTimeFormatOptions
	absolute?: boolean
	relative?: boolean
	nospace?: boolean
	tipFormat?: dateTimeFormatOptions
	tipTransform?: (formattedDate: string) => string
}>(), {
	tipTransform: String,
})

const now = new Date()
const currentYear = getZonedParts(now).year
const weekMs = 7 * 24 * 60 * 60 * 1000

const parsed = computed(() => {
	if (!props.date)
		return null
	try {
		return toDate(props.date)
	}
	catch {
		return null
	}
})

const parsedYear = computed(() => parsed.value ? getZonedParts(parsed.value).year : undefined)

const relative = computed(() => props.absolute || !parsed.value
	? false
	: props.relative || (now.getTime() - parsed.value.getTime()) < weekMs,
)

const mounted = useMounted()
const tooltip = computed(() => mounted.value && parsed.value
	? props.tipTransform(toZdtLocaleString(parsed.value, props.tipFormat))
	: props.date as string,
)
</script>

<template>
<span :title="tooltip">
	<Icon v-if="icon" :name="icon" />
	<template v-if="icon && !nospace">&nbsp;</template>

	<span v-if="!parsed">Invalid Date</span>

	<time
		v-else-if="format"
		:datetime="toInstantString(parsed)"
		v-text="toZdtLocaleString(parsed, format)"
	/>

	<NuxtTime
		v-else
		:datetime="toInstantString(parsed)"
		:relative
		:year="parsedYear === currentYear ? undefined : '2-digit'"
		month="long"
		day="numeric"
		numeric="auto"
	/>
</span>
</template>
