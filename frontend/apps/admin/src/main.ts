import {createApp} from 'vue'
import {createPinia} from 'pinia'
import {createRouter,createWebHistory} from 'vue-router'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import '@xiangkou/shared/styles/tokens.css'
import '@xiangkou/shared/styles/element-theme.css'
import './styles/admin.css'
import App from './App.vue'
import {t} from '@xiangkou/shared'
import {notice,fail,authenticated,clearSession} from './utils'
const router=createRouter({history:createWebHistory('/admin/'),routes:[
{path:'/login',component:()=>import('./Login.vue')},
{path:'/',component:()=>import('./Dashboard.vue')},
{path:'/dishes',component:()=>import('./Dishes.vue')},
{path:'/categories',component:()=>import('./Categories.vue')},
{path:'/orders',component:()=>import('./Orders.vue')},
{path:'/tables',component:()=>import('./Tables.vue')},
{path:'/ai',component:()=>import('./AiCenter.vue')},
{path:'/words',component:()=>import('./Words.vue')},
{path:'/settings',component:()=>import('./Settings.vue')},
{path:'/:pathMatch(.*)*',redirect:'/'}
]})
router.beforeEach(to=>{if(to.path!=='/login'&&!authenticated())return {path:'/login',query:{redirect:to.fullPath}}})
function expire(){
 const page=router.currentRoute.value
 if(page.path==='/login')return
 clearSession();notice(t('admin.noAuth'))
 void router.replace({path:'/login',query:{redirect:page.fullPath}})
}
window.addEventListener('auth-expired',expire)
setInterval(()=>{if(!authenticated())expire()},30000)
const app=createApp(App).use(createPinia()).use(router).use(ElementPlus,{locale:zhCn})
app.config.errorHandler=(err)=>{
 if(err instanceof Error&&err.message.startsWith('HTTP ')){if(err.message!=='HTTP 401')fail();return}
 console.error(err);fail()
}
app.mount('#app')
