import {createApp,nextTick} from 'vue'
import KitchenTicket from './KitchenTicket.vue'
import type {Order} from '../types'
export async function printTicket(order:Order,customer=false,name?:string,index?:number){
 const frame=document.createElement('iframe')
 frame.style.cssText='position:fixed;width:0;height:0;border:0;bottom:0;'
 document.body.append(frame)
 const win=frame.contentWindow!,doc=win.document
 doc.body.style.margin='0'
 const styles=Array.from(document.querySelectorAll('style,link[rel=stylesheet]'),s=>{
 const copy=s.cloneNode(true) as HTMLElement
 const ready=copy.tagName==='LINK'?new Promise<void>(ok=>{copy.onload=copy.onerror=()=>ok()}):Promise.resolve()
 doc.head.append(copy)
 return ready
 })
 const app=createApp(KitchenTicket,{order,customer,name,index})
 app.mount(doc.body)
 await Promise.all([...styles,nextTick(),doc.fonts.ready])
 function dispose(){if(frame.isConnected){app.unmount();frame.remove()}}
 win.addEventListener('afterprint',dispose,{once:true})
 setTimeout(dispose,60000)
 win.print()
}
