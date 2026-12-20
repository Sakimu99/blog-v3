import { LazyPopoverSearch } from '#components'

export const useSearchStore = defineStore('search', () => {
	// 搜索框应和侧边栏状态联动
	const layoutStore = useLayoutStore()
	const modalStore = useModalStore()

	const word = ref('')
	const debouncedWord = refDebounced(word)

	const {
		open: _open,
		close: _close,
	} = modalStore.use(() => h(LazyPopoverSearch, {
		onClose: () => {
			_close()
			layoutStore.close()
		},
	}), {
		unique: true,
		duration: 200,
	})

	// 从外部调用时应该操作 layoutStore
	watch(() => layoutStore.state, (state) => {
		if (state !== 'search')
			return _close()

		const selected = window.getSelection()?.toString().trim().slice(0, 120)
		if (selected)
			word.value = selected
		_open()
	})

	return {
		word,
		debouncedWord,
	}
})
