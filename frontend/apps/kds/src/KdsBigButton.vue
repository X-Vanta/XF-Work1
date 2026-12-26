<script setup lang="ts">
import {onBeforeUnmount,ref} from 'vue'
const emit=defineEmits<{apply:[]}>()
const holding=ref(false),nudged=ref(false)
let id=0,tipId=0,applied=false
function cancel(released=false){
 const wasHolding=holding.value
 clearTimeout(id)
 holding.value=false
 if(released&&wasHolding&&!applied){
  nudged.value=true
  clearTimeout(tipId)
  tipId=window.setTimeout(()=>{nudged.value=false},1400)
 }
}
function hold(){
 if(holding.value)return
 applied=false
 holding.value=true
 id=window.setTimeout(()=>{applied=true;cancel(false);emit('apply')},150)
}
onBeforeUnmount(()=>{clearTimeout(id);clearTimeout(tipId)})
</script>
<template><button class="big" :class="{holding,nudge:nudged}" @click.stop @pointerdown.left="hold" @pointerup="cancel(true)" @pointercancel="cancel(false)" @pointerleave="cancel(false)" @keydown.space.prevent="!$event.repeat&&hold()" @keydown.enter.prevent="!$event.repeat&&hold()" @keyup="cancel(true)" @blur="cancel(false)" title="按住片刻确认"><slot/><span v-if="nudged" class="hint">请按住片刻</span></button></template>