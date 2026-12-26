import {createApp} from 'vue'
import {createPinia} from 'pinia'
import {createRouter,createWebHistory} from 'vue-router'
import '@xiangkou/shared/styles/tokens.css'
import '@xiangkou/shared/styles/kds-theme.css'
import './style.css'
import App from './App.vue'
import KdsStart from './KdsStart.vue'
import KdsBoard from './KdsBoard.vue'
import KdsMerge from './KdsMerge.vue'
import KdsDone from './KdsDone.vue'
import {useKitchen} from './store'
const router=createRouter({history:createWebHistory('/kds/'),routes:[
{path:'/start',component:KdsStart},{path:'/',component:KdsBoard},{path:'/merge',component:KdsMerge},{path:'/done',component:KdsDone},{path:'/:pathMatch(.*)*',redirect:'/'}
]})
router.beforeEach(to=>{
 const s=useKitchen()
 if(to.path==='/start')s.stop()
 else if(!s.started)return '/start'
})
window.addEventListener('auth-expired',()=>{localStorage.removeItem('xiangkou:kdsToken');void router.replace('/start')})
createApp(App).use(createPinia()).use(router).mount('#app')
