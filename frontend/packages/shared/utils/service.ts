import {request,useMock} from '../realtime/http'
import type {Order} from '../types'
import {bus} from '../realtime/bus'
export const demoPin='1234'
export const currentPin=()=>localStorage.getItem('xiangkou:pin')??demoPin
export async function savePin(pin:string){
 if(useMock){localStorage.setItem('xiangkou:pin',pin);localStorage.removeItem('xiangkou:kdsToken');bus.pinChanged()}
 else await request('/kds/pin',{pin},{method:'PUT'})
}
export const clock=(at:number)=>new Date(at).toTimeString().slice(0,8)
export const tableLabel=(o:Order)=>o.dineType==='takeaway'?'打包':o.table+' 桌'
export const delivery=(o:Order)=>o.timeline.received===undefined?null:Math.max(0,(o.timeline.received-o.createdAt)/1000)
export function formatSec(sec:number|null){
 if(sec===null||!Number.isFinite(sec))return '—'
 const safe=Math.max(0,sec)
 if(safe<60)return (safe<10?safe.toFixed(1):String(Math.round(safe)))+' 秒'
 const total=Math.round(safe),m=Math.floor(total/60),s=total%60
 return s?m+' 分 '+s+' 秒':m+' 分钟'
}
export const seconds=(o:Order)=>delivery(o)===null?'—':(delivery(o)??0).toFixed(2)+' 秒'
export const duration=(o:Order)=>formatSec(delivery(o))
export const active=(o:Order)=>!['done','cancelled'].includes(o.status)
export const mean=(values:number[])=>values.length?values.reduce((a,b)=>a+b,0)/values.length:0
export function sequence(o:Order,orders:Order[]){
 return o.dineType==='takeaway'?1:orders.filter(v=>v.table===o.table&&v.createdAt<=o.createdAt&&v.orderNo.slice(0,8)===o.orderNo.slice(0,8)&&v.status!=='cancelled').length
}
