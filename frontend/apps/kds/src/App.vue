<script setup lang="ts">
import {computed} from 'vue'
import {Bell,BellOff,Moon,RotateCcw,X} from 'lucide-vue-next'
import {bus,t} from '@xiangkou/shared'
import {useRouter} from 'vue-router'
import {clock,sequence} from '@xiangkou/shared/utils/service'
import Seal from '@xiangkou/shared/ui/Seal.vue'
import KitchenTicket from '@xiangkou/shared/ui/KitchenTicket.vue'
import KdsTicket from './KdsTicket.vue'
import {useKitchen} from './store'
const k=useKitchen(),detail=computed(()=>k.get(k.detail)),preview=computed(()=>k.get(k.preview))
const router=useRouter()
async function logout(){
 try{await bus.kdsLogout();await router.replace('/start')}
 catch{k.problem='退出失败，请检查连接后重试'}
}
const lost=computed(()=>k.offline&&k.now-k.offline>3000)
</script>
<template>
<div class="rotate"><RotateCcw :size="56"/>{{t('kds.rotate')}}</div>
<div class="screen" @keydown.esc="k.preview?k.preview='':k.detail=''">
<template v-if="k.started">
<header class="bar" :class="{muted:!k.sound}">
<div class="brand serif"><Seal :text="k.shop.name" :size="32"/>{{k.shop.name}} · 后厨</div><time class="num">{{clock(k.now)}}</time>
<span><i class="dot" :class="{down:k.offline}"/>{{lost?'已断开':k.offline?'重连中':'已连接'}}</span>
<span v-if="!k.shop.open"><Moon/>{{t('kds.closed')}}</span><small>{{t('kds.todayCount',{n:k.today.length})}}</small>
<nav><RouterLink to="/">{{t('kds.viewBoard')}}</RouterLink><RouterLink to="/merge">{{t('kds.viewMerge')}}</RouterLink><RouterLink to="/done">已完成</RouterLink></nav>
<button @click="k.sound=!k.sound"><component :is="k.sound?Bell:BellOff" :size="28"/>{{t(k.sound?'kds.soundOn':'kds.soundOff')}}</button>
<button @click="logout">退出</button>
</header>
<div v-if="lost||k.problem||k.recovered" class="strip" :class="{good:!lost&&!k.problem}">{{lost?t('kds.disconnected'):k.problem||k.recovered}}<button v-if="k.problem" @click="k.pull()">重试</button></div>
</template>
<RouterView/>
<div v-if="detail" class="mask" @click.self="k.detail=''"><KdsTicket :order="detail" large/></div>
<div v-if="preview" class="mask" @click.self="k.preview=''"><div class="paper" role="dialog"><h2>预览小票<button aria-label="关闭预览" @click="k.preview=''"><X/></button></h2>
<KitchenTicket :order="preview" :name="k.shop.name" :index="sequence(preview,k.orders)"/>
<button class="big" @click="k.print(preview)">打印小票</button></div></div>
<button v-if="k.undo" class="undo" :key="k.undo.at" @click="k.revert()">{{k.undo.text}}</button>
</div></template>
