<script setup lang="ts">
import {onMounted,ref} from 'vue'
import {bus,useMock,request} from '@xiangkou/shared'
import {notice} from './utils'
import {useAdmin} from './store'
import prompt from './system-prompt.txt?raw'
const s=useAdmin(),key=ref(''),hasApiKey=ref(false),feedback=ref(''),testing=ref(false),limit=ref(s.shop.recommendationLimit??6)
const providers={DeepSeek:['https://api.deepseek.com','deepseek-chat'],'通义千问':['https://dashscope.aliyuncs.com/compatible-mode/v1','qwen-plus'],'自定义':['','']}
const config=ref({provider:'DeepSeek' as keyof typeof providers,baseUrl:providers.DeepSeek[0],model:'deepseek-chat',temperature:.4})
onMounted(async()=>{
 if(useMock){try{Object.assign(config.value,JSON.parse(localStorage.aiConfig??'{}'))}catch{notice('本机配置读取失败，已使用默认值')}}
 else{
 const {provider,baseUrl,model,temperature,hasApiKey:saved}=await request<typeof config.value & {hasApiKey?:boolean}>('/admin/ai')
 config.value={provider,baseUrl,model,temperature}
 hasApiKey.value=Boolean(saved)
 }
})
function provider(){[config.value.baseUrl,config.value.model]=providers[config.value.provider]}
async function save(){
 if(!config.value.model||!/^https?:\/\//.test(config.value.baseUrl)){notice('请检查模型和服务地址');return}
 try{
 if(useMock)localStorage.aiConfig=JSON.stringify(config.value)
 else await request('/admin/ai',{...config.value,apiKey:key.value||undefined},{method:'PUT'})
 if(key.value.trim())hasApiKey.value=true
 key.value=''
 await bus.updateSettings({recommendationLimit:limit.value})
 notice('已保存')
 }catch(e){notice(e instanceof Error&&e.message?e.message:'保存失败，请检查连接')}
}
async function test(){
 if(!config.value.model||!/^https?:\/\//.test(config.value.baseUrl)){feedback.value='请先填写正确的服务地址和模型名';return}
 testing.value=true
 const at=performance.now()
 try{
 let text=''
 if(useMock){
 for await(const event of bus.chat({sessionId:'connection-test',table:'后台',cart:[],message:'你好',mode:'standard',dineType:'dine_in'},new AbortController().signal))if(event.event==='delta')text+=event.data.text
 }else text=(await request<{text:string}>('/admin/ai/test',{...config.value,apiKey:key.value||undefined,message:'你好'},{signal:AbortSignal.timeout(18000)})).text
 feedback.value=(useMock?'本地演示 · ':'')+'连接正常 · '+((performance.now()-at)/1000).toFixed(2)+' 秒 · 回复　'+text
 }catch(e){feedback.value=e instanceof Error&&e.message?e.message:'连接失败，请检查配置'}finally{testing.value=false}
}
async function debug(){Object.assign(s.shop,await bus.updateSettings({showAiDebug:!s.shop.showAiDebug}));notice('已同步到顾客端')}
</script>
<template><section class="form"><div class="card">
<h2>模型服务</h2>
<small v-if="useMock">当前为 local-mock，测试使用本地对话。请勿填写真实密钥。</small>
<label>模型服务商<el-radio-group v-model="config.provider" @change="provider"><el-radio v-for="(_,id) in providers" :key="id" :value="id">{{id}}</el-radio></el-radio-group></label>
<label>Base URL<el-input v-model="config.baseUrl" :readonly="config.provider!=='自定义'" :placeholder="config.provider==='自定义'?'https://域名/v1 或完整 /v1/chat/completions 地址':'切换为「自定义」后可填写第三方接口地址'"/></label>
<label>API Key<el-input v-model="key" type="password" autocomplete="new-password" placeholder="粘贴 API Key · 只写，留空保存则保留现有密钥"/></label>
<small v-if="!useMock" :class="hasApiKey?'green':'red'">{{hasApiKey?'已保存密钥（留空保存将保留现有密钥）':'尚未配置密钥，顾客端 AI 问答暂不可用'}}</small>
<label>模型名<el-input v-model="config.model" placeholder="请填写服务商支持的精确模型名"/></label>
<label>温度 {{config.temperature}}<el-slider v-model="config.temperature" :min="0" :step=".1" :max="1"/>越低越稳定</label>
<label>推荐数量上限<el-input-number v-model="limit" :min="1" :max="6" :step-strictly="true"/></label>
<label>顾客端展示 AI 过程<el-switch :model-value="s.shop.showAiDebug" @change="debug"/></label>
<div class="row"><el-button :loading="testing" @click="test">测试连接</el-button><el-button type="primary" @click="save">保存配置</el-button></div><p role="status">{{feedback}}</p>
<details><summary>系统提示词 · 查看全文</summary><pre>{{prompt}}</pre></details>
</div></section></template>