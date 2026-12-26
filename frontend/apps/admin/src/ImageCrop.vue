<script setup lang="ts">
import {ref,shallowRef,watchEffect} from 'vue'
import {notice} from './utils'
defineProps<{src?:string}>()
const emit=defineEmits<{crop:[image:string,thumbnail:string]}>()
const image=shallowRef<HTMLImageElement>(),canvas=ref<HTMLCanvasElement>(),zoom=ref(1),x=ref(0),y=ref(0)
let drag:{x:number;y:number}|undefined
async function load(file?:File){
 if(!file)return
 if(file.size>5*1024*1024){notice('图片太大了，请小于 5MB');return}
 if(!['image/jpeg','image/webp','image/png'].includes(file.type)){notice('请选择 JPG、PNG 或 WebP');return}
 const img=new Image()
 img.src=URL.createObjectURL(file)
 try{await img.decode();image.value=img;zoom.value=1;x.value=y.value=0}
 catch{notice('图片读取失败')}finally{URL.revokeObjectURL(img.src)}
}
watchEffect(()=>{
 const img=image.value,ctx=canvas.value?.getContext('2d')
 if(!img||!ctx)return
 const scale=Math.max(1200/img.width,900/img.height)*zoom.value
 const w=img.width*scale,h=img.height*scale
 x.value=Math.min((w-1200)/2,Math.max((1200-w)/2,x.value))
 y.value=Math.min((h-900)/2,Math.max((900-h)/2,y.value))
 ctx.drawImage(img,(1200-w)/2+x.value,(900-h)/2+y.value,w,h)
})
function move(e:PointerEvent){
 if(!drag||!canvas.value)return
 const scale=1200/canvas.value.clientWidth
 x.value+=(e.clientX-drag.x)*scale;y.value+=(e.clientY-drag.y)*scale
 drag={x:e.clientX,y:e.clientY}
}
function save(){
 const el=canvas.value!,thumb=document.createElement('canvas')
 thumb.width=192;thumb.height=144
 thumb.getContext('2d')!.drawImage(el,0,0,192,144)
 emit('crop',el.toDataURL('image/webp',.75),thumb.toDataURL('image/webp',.75));image.value=undefined
}
</script>
<template>
<label class="upload" @dragover.prevent @drop.prevent="load($event.dataTransfer?.files[0])">
<input type="file" accept="image/png,image/jpeg,image/webp" hidden @change="load(($event.target as HTMLInputElement).files?.[0]);($event.target as HTMLInputElement).value=''">
<img v-if="src" :src="src" alt="菜品图片"/><span v-else>拖拽或点击上传<br>JPG / PNG / WebP ≤ 5MB</span></label>
<el-dialog append-to-body :model-value="!!image" title="裁剪为 4:3" width="480px" @close="image=undefined">
<canvas ref="canvas" width="1200" height="900" @pointerdown="drag={x:$event.clientX,y:$event.clientY};canvas?.setPointerCapture($event.pointerId)" @pointermove="move" @pointerup="drag=undefined" @pointercancel="drag=undefined"/>
<small>拖动图片调整位置，滑动缩放</small><el-slider v-model="zoom" :step=".05" :min="1" :max="5"/>
<template #footer><el-button @click="zoom=1;x=y=0">居中</el-button> <el-button type="primary" @click="save">确认裁剪</el-button></template>
</el-dialog></template>
<style scoped>.upload{display:grid;place-items:center;width:240px;height:180px;border:1px dashed var(--line-strong);border-radius:10px;cursor:pointer;text-align:center;color:var(--ink-2);overflow:hidden}img,canvas{width:100%}canvas{touch-action:none;cursor:move}</style>