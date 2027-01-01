<script setup lang="ts">
import { Search, X } from 'lucide-vue-next'
import { onMounted, ref } from 'vue'
import { tr } from '../../feedback'
import { showSheet } from '../../router'
defineProps<{ active?: boolean }>()
const value = defineModel<string>()
defineEmits<{ enter: [] }>()
const input = ref<HTMLInputElement>()
onMounted(() => input.value?.focus())
function clear() {
  value.value = ''
  input.value?.focus()
}
</script>
<template>
  <div v-if="active" class="search row grow">
    <Search /><input
      ref="input"
      v-model="value"
      maxlength="200"
      :placeholder="tr('menu.searchPh')"
      @keydown.enter="$emit('enter')"
    /><button v-if="value" :aria-label="tr('common.close')" @click="clear">
      <X />
    </button>
  </div>
  <button v-else class="search row block" @click="showSheet('search')">
    <Search /><span class="search-text">{{ tr('menu.searchPh') }}</span>
  </button>
</template>
<style scoped>
.search {
  background: var(--c-surface);
  border: var(--hairline);
  color: var(--c-text-placeholder);
  padding-inline: var(--sp-4);
  border-radius: var(--r-pill);
  height: 40px;
  min-height: 40px;
}
.search input {
  color: var(--ink);
}
.search svg.lucide {
  width: 18px;
}
</style>
