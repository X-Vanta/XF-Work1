import type {Order,CartItem} from '@xiangkou/shared'
import {netQty} from '../../../packages/shared/utils/price'
interface Batch{name:string;id:number;total:number;specs:Map<string,number>[];notes:Map<string,number>;sources:{order:Order;item:CartItem;notes:string[]}[]}
const drinkLike=/汤$|粥$|茶$|豆浆|可乐|雪碧|汽水|果汁|啤酒|饮料|酸梅/
const cookRemark=/香菜|葱|蒜|辣|盐|油|醋|花生|芝麻|麻|熟|软|硬|多放|少放|不要/
function count(group:Map<string,number>,key:string,qty:number){if(key)group.set(key,(group.get(key)??0)+qty)}
export function merge(orders:Order[]){
 const batches=new Map<number,Batch>()
 for(const order of orders){
 if(!['submitted','received','cooking'].includes(order.status))continue
 for(const item of order.items){
 const qty=netQty(item)
 if(!qty)continue
 const id=item.dishId
 const b:Batch=batches.get(id)??{id,name:item.name,total:0,specs:[],notes:new Map(),sources:[]}
 b.total+=qty
 if(item.specKey!=='default')item.specKey.split('|').forEach((s,i)=>s.split('+').forEach(v=>count(b.specs[i]??=new Map(),v,qty)))
 const orderNote=order.remark&&(drinkLike.test(item.name)&&cookRemark.test(order.remark)?'':order.remark)
 const notes=[...new Set([item.remark,orderNote].filter(Boolean))]
 b.sources.push({order,item,notes})
 for(const note of notes)count(b.notes,note,qty)
 batches.set(id,b)
 }
 }
 return [...batches.values()].sort((a,b)=>b.total-a.total)
}
