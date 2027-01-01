<script setup lang="ts">
import {ref} from 'vue'
import {t,type Dish} from '@xiangkou/shared'
import {useAdmin} from './store'
const p=defineProps<{dish:Dish}>(),s=useAdmin(),busy=ref(false),optimistic=ref(false)
async function change(){
 if(busy.value)return
 optimistic.value=!p.dish.soldOut;busy.value=true
 await s.patch(p.dish,{soldOut:optimistic.value})
 busy.value=false
}
</script>
<template><el-switch :disabled="dish.stock===0" class="soldSwitch" inline-prompt :width="64" :aria-label="dish.name+'售罄'" :model-value="busy?optimistic:dish.soldOut" :loading="busy" :active-text="t('admin.soldOutOn')" :inactive-text="t('admin.soldOutOff')" @change="change"/></template>
<style scoped>.soldSwitch{height:36px}.soldSwitch :deep(.el-switch__core){height:28px;border-radius:36px}.soldSwitch:not(.is-checked) :deep(.is-text){color:var(--ink)}@media(max-width:767px){.soldSwitch :deep(.el-switch__core){height:36px}}</style>
