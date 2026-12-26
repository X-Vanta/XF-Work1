<script setup lang="ts">
import {computed,onUnmounted,ref} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {bus,request,t,useMock} from '@xiangkou/shared'
import Seal from '@xiangkou/shared/ui/Seal.vue'
import {authKey,clearSession} from './utils'
const route=useRoute(),router=useRouter()
const user=ref(''),password=ref(''),remember=ref(true),busy=ref(false),error=ref(''),attempt=ref(0),now=ref(Date.now()),until=ref(Number(localStorage.lockUntil||0))
const timer=setInterval(()=>now.value=Date.now(),500)
onUnmounted(()=>clearInterval(timer))
const locked=computed(()=>now.value<until.value)
async function login(){
 if(busy.value||locked.value)return
 error.value=''
 if(!user.value.trim()||password.value.length<6){error.value='请填写账号和至少 6 位密码';attempt.value++;return}
 busy.value=true
 try{
 if(useMock){
 if(user.value.trim()!=='admin'||password.value!==(localStorage.demoAdminPassword||'123456'))throw Error()
 }else await request('/admin/login',{username:user.value,password:password.value,remember:remember.value})
 localStorage.loginAttempts='0';clearSession()
 const store=remember.value?localStorage:sessionStorage
 store.setItem(authKey,String(Date.now()+(remember.value?7:1)*86400000))
 bus.reconnect()
 const path=String(route.query.redirect??'/')
 await router.replace(/^\/(?!\/)/.test(path)&&!path.startsWith('/login')?path:'/')
 }catch{
 error.value=t('admin.loginFail');attempt.value++
 const n=Number(localStorage.loginAttempts||0)+1
 localStorage.loginAttempts=String(n%5)
 if(n>=5){until.value=Date.now()+60000;localStorage.lockUntil=String(until.value)}
 }finally{busy.value=false}
}
</script>
<template><main class="login"><Seal :size="72"/><h1>{{t('admin.loginTitle')}}</h1>
<form class="card stack" :key="attempt" :class="{shake:attempt}" @submit.prevent="login">
<label>{{t('admin.loginUser')}}<el-input v-model="user" autocomplete="username" placeholder="账号"/></label>
<label>{{t('admin.loginPwd')}}<el-input v-model="password" type="password" autocomplete="current-password" placeholder="密码" show-password/></label>
<small role="alert" class="red" v-if="error||locked">{{locked?'试错次数太多，1 分钟后再试':error}}</small>
<el-checkbox v-model="remember">7 天内免登录</el-checkbox>
<el-button type="primary" native-type="submit" :loading="busy" :disabled="locked">{{t('admin.loginBtn')}}</el-button></form>
</main></template>