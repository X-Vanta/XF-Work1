<script setup lang="ts">
import {computed,onMounted,ref,watch} from 'vue'
import {bus,findWords,useMock,request,type StoreSettings} from '@xiangkou/shared'
import {savePin} from '@xiangkou/shared/utils/service'
import Seal from '@xiangkou/shared/ui/Seal.vue'
import {useAdmin} from './store'
import {clone,notice,guard} from './utils'
import WordCheckResult from './WordCheckResult.vue'
const s=useAdmin()
const defaults={phone:'',address:'',periods:[{start:s.shop.openTime,end:s.shop.closeTime}],automatic:false,noticeVisible:true,maxItems:99,showPeople:true,cookMinutes:4,stoves:2,autoPrint:'manual',voiceService:'阿里云',voiceRate:1,voiceName:'',shareTitle:s.shop.name+' · 扫码点单',shareText:'{table} 桌 · 说一句话，帮你配好一桌菜',shareImage:''}
const draft=ref<StoreSettings>({...defaults,...clone(s.shop)} as StoreSettings),fee=ref(s.shop.packFee/100),pin=ref(''),saving=ref(false)
watch(()=>draft.value.name,(name,before)=>{
 if(!draft.value.shareTitle || draft.value.shareTitle===before+' · 扫码点单')draft.value.shareTitle=name+' · 扫码点单'
})
function backup(){
 const link=document.createElement('a')
 link.href=bus.backupExportUrl()
 link.download=useMock?'门店演示数据.json':'门店备份.db'
 link.click()
 if(useMock)setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
const notifications=ref({wecom:'',feishu:'',events:['新单','叫店员','超时','催单']})
if(useMock)try{Object.assign(notifications.value,JSON.parse(localStorage.getItem('xiangkou:notifications')??'{}'))}catch{/* defaults */}
const snapshot=()=>JSON.stringify([draft.value,fee.value,pin.value,notifications.value])
const initial=ref(snapshot()),count=computed(()=>{const before=JSON.parse(initial.value);return Object.keys(draft.value).filter(k=>JSON.stringify(draft.value[k as keyof StoreSettings])!==JSON.stringify(before[0][k])).length+Number(fee.value!==before[1])+Number(pin.value!==before[2])+Number(JSON.stringify(notifications.value)!==JSON.stringify(before[3]))})
guard(()=>count.value>0)
const feedback=ref<Record<string,string>>({}),testing=ref('')
onMounted(async()=>{if(!useMock)try{Object.assign(notifications.value,await request('/admin/notifications'));initial.value=snapshot()}catch{feedback.value.wecom='群通知配置读取失败，请刷新重试'}})
const wait=computed(()=>Math.ceil(3/(draft.value.stoves||1))*(draft.value.cookMinutes||1))
function reset(){const [d,f,p,n]=JSON.parse(initial.value);draft.value=d;fee.value=f;pin.value=p;notifications.value=n}
async function save(){
 if(!draft.value.name.trim()||findWords(draft.value.notice,s.words).length){notice('请检查店名和公告内容');return}
 const periods=draft.value.periods??[]
 if(!periods.length||periods.some(p=>!p.start||!p.end||p.start>=p.end)||periods.some((p,i)=>periods.some((q,j)=>j<i&&p.start<q.end&&p.end>q.start))){notice('请填写有效且不重叠的营业时段');return}
 if((draft.value.urgentMinutes??0)<=draft.value.warnMinutes){notice('紧急阈值应大于提醒阈值');return}
 if(pin.value&&!/^\d{4}$/.test(pin.value)){notice('口令应为 4 位数字');return}
 if(!Number.isFinite(fee.value)||fee.value<0||fee.value>999.99){notice('请检查打包费');return}
 saving.value=true
 try{
 const data={...clone(draft.value),packFee:Math.round(fee.value*100),openTime:periods[0].start,closeTime:periods.at(-1)!.end}
 Object.assign(s.shop,await bus.updateSettings(data))
 if(pin.value)await savePin(pin.value)
 if(useMock)localStorage.setItem('xiangkou:notifications',JSON.stringify(notifications.value))
 else await request('/admin/notifications',notifications.value,{method:'PUT'})
 draft.value=clone(s.shop);pin.value='';initial.value=snapshot();notice('已保存，已同步到顾客端和后厨')
 }catch{notice('保存失败，请检查连接后重试')}finally{saving.value=false}
}
async function test(kind:'wecom'|'feishu'){
 const url=notifications.value[kind]
 if(!/^https:\/\//.test(url)){feedback.value[kind]='发送失败，请检查地址';return}
 testing.value=kind
 try{
 if(useMock)feedback.value[kind]='本地演示已校验地址，未向群发送消息'
 else{await request('/admin/notifications/test',{kind,url});feedback.value[kind]='测试消息已发送，请到群里查看'}
 }catch{feedback.value[kind]='发送失败，请检查地址'}finally{testing.value=''}
}
function listen(){
 if(!('speechSynthesis' in window)){notice('当前浏览器不支持朗读');return}
 speechSynthesis.cancel();const u=new SpeechSynthesisUtterance('您点了三样，一共三十元');u.lang='zh-CN';u.rate=draft.value.voiceRate??1
 const voice=speechSynthesis.getVoices().find(v=>v.name===draft.value.voiceName);if(voice)u.voice=voice
 speechSynthesis.speak(u)
}
</script>
<template><section class="form stack">
<div class="save-hint between" :class="{dirty:count>0}">
  <span>{{count?'当前有 '+count+' 项修改尚未保存':'修改下方设置后，可点击右侧或底部的「保存设置」即时同步至顾客端与后厨'}}</span>
  <div class="row">
    <el-button v-if="count" size="small" @click="reset">放弃修改</el-button>
    <el-button size="small" :type="count?'primary':'default'" :disabled="!count" :loading="saving" @click="save">保存设置</el-button>
  </div>
</div>
<div class="card"><h2>基本信息</h2><div class="row"><Seal :text="draft.name" :size="48"/><small>印章 Logo · 随店名自动呈现</small></div>
<label>店名<el-input v-model="draft.name" aria-label="店名" maxlength="20"/></label><label>联系电话<el-input v-model="draft.phone" aria-label="联系电话" maxlength="30"/></label><label>地址<el-input v-model="draft.address" maxlength="100"/></label></div>
<div class="card"><h2>营业时间</h2><div class="filters" v-for="(p,i) in draft.periods" :key="i"><input type="time" v-model="p.start" aria-label="开始营业"/>至<input type="time" v-model="p.end" aria-label="结束营业"/><el-button @click="draft.periods?.splice(i,1)">删除时段</el-button></div><el-button @click="draft.periods?.push({start:'17:00',end:'21:30'})">添加时段</el-button><label>自动按时营业 / 打烊<el-switch v-model="draft.automatic"/></label><label>当前营业<el-switch v-model="draft.open"/></label></div>
<div class="card"><h2>公告</h2><el-input type="textarea" v-model="draft.notice" aria-label="公告" maxlength="30" show-word-limit/><WordCheckResult :value="draft.notice" @replace="draft.notice=$event"/><label>顾客端显示<el-switch v-model="draft.noticeVisible"/></label><div class="notice-preview" role="status">{{draft.noticeVisible?draft.notice||'通知条预览':'公告已隐藏'}}</div></div>
<div class="card"><h2>点单</h2><label>打包费（元 / 单）<el-input-number v-model="fee" :min="0" :max="999.99" :precision="2"/></label><label>单笔份数上限<el-input-number v-model="draft.maxItems" :min="1" :max="99" :step-strictly="true"/></label><label>选择用餐人数<el-switch v-model="draft.showPeople"/></label></div>
<div class="card"><h2>出餐预估</h2><label>每单制作分钟<el-input-number v-model="draft.cookMinutes" :min="1" :max="60" :step-strictly="true"/></label><label>并行灶位数<el-input-number v-model="draft.stoves" :min="1" :max="20" :step-strictly="true"/></label><small>预计等待 = ⌈前面单数 ÷ 灶位⌉ × 每单分钟</small><p>前面 3 单 → 约 {{wait}} 分钟</p></div>
<div class="card"><h2>后厨</h2><label>提醒阈值（分钟）<el-input-number v-model="draft.warnMinutes" :min="1" :max="59"/></label><label>紧急阈值（分钟）<el-input-number v-model="draft.urgentMinutes" :min="2" :max="60"/></label><label>自动打印<el-select v-model="draft.autoPrint"><el-option v-for="(label,value) in {manual:'手动',new:'下单时',ready:'出餐时'}" :key="value" :value="value" :label="label"/></el-select></label><label>新门店口令<el-input v-model="pin" type="password" maxlength="4" inputmode="numeric" placeholder="4 位数字，留空不修改"/></label><small>更新口令后，后厨需重新登录。</small></div>
<div class="card"><h2>群通知</h2><template v-for="(label,key) in {wecom:'企业微信',feishu:'飞书'}" :key="key"><label>{{label}} Webhook<el-input v-model="notifications[key]" type="password" autocomplete="off"/></label><el-button :loading="testing===key" @click="test(key)">发送测试消息</el-button><p role="status" :class="feedback[key]?.includes('失败')?'red':'green'">{{feedback[key]}}</p></template><el-checkbox-group v-model="notifications.events"><el-checkbox v-for="v in ['新单','叫店员','超时','催单']" :key="v" :value="v">{{v}}</el-checkbox></el-checkbox-group><small v-if="useMock">演示模式只保存在本机。生产 Webhook 由服务端保管和调用。</small></div>
<div class="card"><h2>长辈模式语音</h2><label>语音服务<el-select v-model="draft.voiceService"><el-option v-for="v in ['阿里云','讯飞']" :key="v" :value="v" :label="v"/></el-select></label><label>音色名称<el-input v-model="draft.voiceName" placeholder="留空使用浏览器中文默认音色"/></label><label>语速 {{draft.voiceRate}}<el-slider v-model="draft.voiceRate" :min=".5" :max="1.5" :step=".1"/></label><el-button @click="listen">试听</el-button><small v-if="useMock">本地试听使用浏览器语音，云语音服务待后端接入。</small></div>
<div class="card"><h2>微信分享配置</h2><label>分享标题<el-input v-model="draft.shareTitle" maxlength="40"/></label><label>分享描述<el-input v-model="draft.shareText" maxlength="100"/></label><label>封面地址<el-input v-model="draft.shareImage" placeholder="300 × 300 PNG 的 HTTPS 地址"/></label><small>分享需公众号 JSSDK 授权，当前同步页面标题和 Open Graph 信息。</small></div>
<div class="card"><h2>数据运维</h2><p>请将备份文件存放在安全的位置。</p><el-button @click="backup">下载数据库热备份</el-button><small v-if="useMock">演示模式导出本机 JSON 数据。</small></div>
<div v-if="count" class="stick"><span class="grow">有 {{count}} 项修改未保存</span><el-button @click="reset">放弃</el-button><el-button type="primary" :loading="saving" @click="save">保存设置</el-button></div>
</section></template>
<style scoped>input[type=time]{background:var(--paper-raised);color:var(--ink);border:1px solid var(--line-strong);border-radius:6px;padding:8px;max-width:38%}.notice-preview{padding:12px;background:var(--paper-sunken);border-radius:8px;color:var(--ink-2);overflow-wrap:anywhere}.save-hint{padding:12px 16px;border-radius:12px;background:var(--paper-raised);border:var(--hairline);font-size:13px;color:var(--ink-2)}.save-hint.dirty{border-color:var(--cinnabar);background:var(--cinnabar-soft);color:var(--cinnabar)}</style>
