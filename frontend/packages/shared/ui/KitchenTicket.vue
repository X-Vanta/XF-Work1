<script setup lang="ts">
import {clock,tableLabel} from '../utils/service'
import {formatPrice,specText,netQty} from '../utils/price'
import type {Order} from '../types'
defineProps<{order:Order;customer?:boolean;name?:string;index?:number}>()
const printed=clock(Date.now())
function wrap(s:string,columns=32){
 let row=0,out=''
 for(const c of s){
 const n=c.charCodeAt(0)>127?2:1
 if(row+n>columns){out+='\n';row=0}
 row+=n;out+=c
 }
 return out
}
</script>
<template><article class="thermal">
<hr class="double"><header>{{name||'巷口小馆'}}<br>{{customer?'顾客联':'后厨单'}}<div v-if="order.parentNo">（加菜单 · 同桌第 {{index||2}} 单）</div></header><hr class="double">
<div class="pickup">取餐号<b>{{order.pickupNo}}</b></div><hr>
<header :class="{inverse:order.dineType==='takeaway'}">{{order.dineType==='takeaway'?'【 打 包 】':'【 '+tableLabel(order)+' · 堂食 】'}}</header><hr>
下单 {{clock(order.createdAt)}}　<span v-if="order.people">人数 {{order.people}} 人</span><hr>
<section v-for="(i,k) in order.items" :key="k">
<strong>{{wrap(netQty(i)+'  '+i.name,25)}}</strong> <span v-if="customer">{{formatPrice(i.price*netQty(i))}}</span>
<div v-if="i.refundedQty">原 {{i.qty}} 份 · 已退 {{i.refundedQty}} 份</div>
<div v-if="specText(i.specKey)">{{wrap(specText(i.specKey),26)}}</div>
<div v-if="i.remark"><b>{{wrap('** '+i.remark+' **',26)}}</b></div>
</section>
<hr><template v-if="order.remark"><b>{{wrap('整单备注 ** '+order.remark+' **')}}</b><hr></template>
共 {{order.items.reduce((s,i)=>s+netQty(i),0)}} 件
<template v-if="customer"><div v-if="order.packFee">打包费 {{formatPrice(order.packFee)}}</div>合计 {{formatPrice(order.totalFen)}}</template>
<hr class="double"><footer>第 {{customer?2:1}} 联 · 打印 {{printed}}</footer>
</article></template>
<style>
@page {size:58mm auto;margin:0}
.thermal{box-sizing:content-box;width:48mm;padding:2mm 5mm;background:var(--paper-raised);color:var(--ink);margin:auto;font:12px/1.45 "Microsoft YaHei",sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;print-color-adjust:exact}
.thermal header,.thermal footer{text-align:center}
.thermal header{font-size:16px;font-weight:bold}
.thermal .pickup{display:flex;justify-content:space-between;align-items:baseline}
.thermal .pickup b{font-size:32px}
.thermal hr{border:none;border-top:1px dashed var(--ink);margin:1.5mm 0}
.thermal hr.double{border-top:2px solid var(--ink)}
.thermal strong{font-size:14px}
.thermal .inverse{background:var(--ink);color:var(--paper-raised)}
.thermal section div{padding-left:4mm}
</style>
