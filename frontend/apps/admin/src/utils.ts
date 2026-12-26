import {ElMessage,ElMessageBox} from 'element-plus'
import {t,yuan,type Order} from '@xiangkou/shared'
import {onBeforeRouteLeave} from 'vue-router'
import {onUnmounted} from 'vue'
export const notice=(message:string)=>ElMessage({message,offset:80,duration:2100,grouping:true})
export const fail=()=>notice('没保存上，再试一次')
export const confirmAction=async(message:string,confirmButtonText='确定')=>ElMessageBox.confirm(message,'请确认',{confirmButtonText,cancelButtonText:'取消'}).then(()=>true,()=>false)
export const confirmPrice=(fen:number)=>confirmAction(t('admin.priceConfirm',{price:yuan(fen)}),'确认改价')
export function fen(text:string){
 if(!/^\d{1,3}(\.\d{1,2})?$/.test(text.trim()))return null
 return Math.round(Number(text)*100)
}
export const clone=<T>(data:T):T=>JSON.parse(JSON.stringify(data))
export const authKey='xiangkou:admin'
export function authenticated(){return [localStorage,sessionStorage].some(store=>Number(store.getItem(authKey))>Date.now())}
export function clearSession(){localStorage.removeItem(authKey);sessionStorage.removeItem(authKey)}
export function guard(dirty:()=>boolean){
 const allow=()=>!authenticated()||!dirty()||confirmAction('有修改还没保存，确定离开？','离开')
 onBeforeRouteLeave(allow)
 const check=(e:BeforeUnloadEvent)=>{if(dirty())e.preventDefault()}
 window.addEventListener('beforeunload',check)
 onUnmounted(()=>window.removeEventListener('beforeunload',check))
 return allow
}
export function download(name:string,blob:Blob){
 const a=document.createElement('a')
 a.download=name;a.href=URL.createObjectURL(blob);a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
export const statuses={submitted:'正在送往后厨',received:'后厨已收单',cooking:'制作中',ready:'请取餐',done:'已完成',cancelled:'已取消'}
export const summary=(o:Order)=>o.items.slice(0,2).map(i=>i.name).join('、')+(o.items.length>2?'等 '+o.items.length+' 样':'')
export function reorder<T extends {id:number;sort:number}>(rows:T[],id:number,target:number){
 const i=rows.findIndex(r=>r.id===id),j=rows.findIndex(r=>r.id===target)
 if(i<0||j<0)return
 rows.splice(j,0,...rows.splice(i,1))
 rows.forEach((r,k)=>r.sort=k+1)
}
export function css(name:string){return getComputedStyle(document.documentElement).getPropertyValue('--'+name).trim()}
