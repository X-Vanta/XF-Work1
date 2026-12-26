<script setup lang="ts">
import {onMounted,onUnmounted,ref} from 'vue'
import {useRouter} from 'vue-router'
import {Delete} from 'lucide-vue-next'
import {bus,t,useMock,request} from '@xiangkou/shared'
import {currentPin} from '@xiangkou/shared/utils/service'
import Seal from '@xiangkou/shared/ui/Seal.vue'
import {useKitchen} from './store'
const router=useRouter(),k=useKitchen(),key='xiangkou:kdsToken'
const valid=ref(Number(localStorage.getItem(key))>Date.now()),pin=ref(''),wrong=ref(false),ok=ref(false),busy=ref(false)
const off=bus.on('kds:pin',()=>{valid.value=ok.value=false;pin.value=''})
async function press(key:string){
 if(valid.value||busy.value)return
 wrong.value=false
 if(key==='Backspace'){pin.value=pin.value.slice(0,-1);ok.value=false;return}
 if(!/^\d$/.test(key)||ok.value)return
 pin.value+=key
 if(pin.value.length<4)return
 busy.value=true
 try{
 if(useMock)ok.value=pin.value===currentPin()
 else {await request('/kds/login',{pin:pin.value});ok.value=true}
 }catch{ok.value=false}finally{busy.value=false}
 if(!ok.value){pin.value='';wrong.value=true}
}
function start(){
 if(!valid.value&&!ok.value)return
 if(!valid.value)localStorage.setItem(key,String(Date.now()+86400000))
 bus.reconnect()
 k.start()
 void router.replace('/')
}
function type(e:KeyboardEvent){
 if(e.key==='Enter'){e.preventDefault();start()}
 else if(e.key==='Backspace'||/^\d$/.test(e.key)){e.preventDefault();void press(e.key)}
}
onMounted(()=>window.addEventListener('keydown',type))
onUnmounted(()=>{off();window.removeEventListener('keydown',type)})
</script>
<template><main class="start">
<Seal :size="96"/>
<template v-if="!valid">
<h1>{{t('kds.startTitle')}}</h1>
<div class="pins" :class="{wrong}"><span class="num" v-for="i in 4" :key="i">{{pin.length>=i?'•':''}}</span></div>
<div :class="{red:wrong}" role="status">{{t(wrong?'kds.pinWrong':'kds.pinPh')}}</div>
<div class="keys"><button class="num" v-for="n in 9" :key="n" @click="press(String(n))">{{n}}</button><span class="key-spacer" aria-hidden="true"></span><button class="num" @click="press('0')">0</button><button aria-label="退格" @click="press('Backspace')"><Delete/></button></div>
</template>
<button class="startBtn" :disabled="!valid&&!ok" @click="start">{{t('kds.start')}}</button>
<small>{{t('kds.startNote')}}</small>
</main></template>