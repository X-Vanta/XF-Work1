<script setup lang="ts">
import {computed,watch,ref} from 'vue'
import {useRouter,useRoute} from 'vue-router'
import {LayoutDashboard,Soup,ListTree,ReceiptText,QrCode,Sparkles,ShieldCheck,Settings,Moon,ChevronDown,ArrowUpRight,Menu} from 'lucide-vue-next'
import {ElMessageBox} from 'element-plus'
import {bus,t,useMock,request} from '@xiangkou/shared'
import Seal from '@xiangkou/shared/ui/Seal.vue'
import {useAdmin} from './store'
import {clearSession,confirmAction,notice} from './utils'
import OrderDrawer from './OrderDrawer.vue'
const s=useAdmin(),router=useRouter(),route=useRoute(),expanded=ref(false)
const nav=[['/',t('admin.navDashboard'),LayoutDashboard],['/dishes',t('admin.navDishes'),Soup],['/categories',t('admin.navCategories'),ListTree],['/orders',t('admin.navOrders'),ReceiptText],['/tables',t('admin.navTables'),QrCode],['/ai',t('admin.navAi'),Sparkles],['/words',t('admin.navWords'),ShieldCheck],['/settings',t('admin.navSettings'),Settings]] as const
const login=computed(()=>route.path==='/login')
watch(login,v=>{if(!v)void s.init()},{immediate:true})
watch(()=>route.path,()=>{expanded.value=false;s.detail='';window.scrollTo(0,0)})
async function toggle(){
 if(s.shop.open&&!await confirmAction(t('admin.closeConfirm')))return
 Object.assign(s.shop,await bus.updateSettings({open:!s.shop.open,automatic:false}))
}
async function account(cmd:string){
 if(cmd==='logout'){
 if(!useMock)await request('/admin/logout',{})
 clearSession();bus.reconnect();await router.replace('/login');return
 }
 const answer=await ElMessageBox.prompt('填写新密码','修改密码',{inputType:'password',inputPattern:/^.{6,}$/,inputErrorMessage:'至少 6 位'}).catch(()=>null)
 if(answer){
 if(useMock)localStorage.demoAdminPassword=answer.value
 else await request('/admin/password',{password:answer.value},{method:'PUT'})
 notice('密码已修改')
 }
}
function customer(){window.open('/?t=A3','_blank','noopener,width=375,height=812')}
</script>
<template>
<RouterView v-if="login"/>
<div v-else class="shell" :class="{expanded}">
<div v-if="expanded" class="veil" @click="expanded=false"/>
<aside class="sidebar">
<div class="row brand"><Seal :size="32"/><div><h2>{{s.shop.name}}</h2><small>店铺后台</small></div></div>
<RouterLink v-for="[path,title,icon] in nav" :key="path" :to="path" :title="title"><component :is="icon"/><span>{{title}}</span><b v-if="path==='/orders'&&s.pending.length">{{s.pending.length}}</b></RouterLink>
<footer><a href="/kds/start" target="_blank" rel="noopener" title="打开后厨屏"><span>打开后厨屏</span><ArrowUpRight/></a><a href="/?t=A3" @click.prevent="customer" title="打开顾客端"><span>打开顾客端</span><ArrowUpRight/></a></footer>
</aside>
<header class="top row">
<button class="mobile" aria-label="打开导航" @click="expanded=true"><Menu/></button>
<h1 class="grow">{{nav.find(item=>item[0]===route.path)?.[1]}}</h1>
<button class="open row" :class="{yes:s.shop.open}" @click="toggle"><i v-if="s.shop.open" class="dot"/><Moon v-else/>{{t(s.shop.open?'admin.open':'admin.closed')}}</button>
<small class="row"><i class="dot" :class="{down:!s.online}"/>{{s.online?'已连接':'重连中'}}</small>
<el-dropdown trigger="click" @command="account"><button class="row"><b class="avatar">{{s.shop.name[0]}}</b>店长<ChevronDown/></button><template #dropdown><el-dropdown-menu><el-dropdown-item command="password">修改密码</el-dropdown-item><el-dropdown-item command="logout">退出登录</el-dropdown-item></el-dropdown-menu></template></el-dropdown>
</header>
<main class="content">
<div v-if="s.error" class="alert">加载失败，请稍后再试 <el-button @click="s.init">重试</el-button></div>
<el-skeleton v-else-if="s.loading" :rows="8" animated/>
<RouterView v-else/>
</main>
<OrderDrawer/>
</div>
</template>