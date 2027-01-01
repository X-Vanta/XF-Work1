<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {netQty,day,formatPrice,yuan,type Order} from '@xiangkou/shared'
import {active,delivery,duration,tableLabel,clock} from '@xiangkou/shared/utils/service'
import {summary,download,statuses} from './utils'
import {useAdmin} from './store'
import StatusTag from './StatusTag.vue'
const s=useAdmin(),status=ref(''),date=ref(day()),dine=ref(''),search=ref(''),quick=ref('全部'),page=ref(1)
const base=computed(()=>s.orders.filter(o=>(!date.value||day(o.createdAt)===date.value)&&(!dine.value||o.dineType===dine.value)&&(o.table+' '+o.pickupNo).toLowerCase().includes(search.value.toLowerCase())))
const groups=computed<Record<string,Order[]>>(()=>({'全部':base.value,'进行中':base.value.filter(active),'已完成':base.value.filter(o=>o.status==='done'),'已取消':base.value.filter(o=>o.status==='cancelled')}))
const rows=computed(()=>groups.value[quick.value].filter(o=>!status.value||o.status===status.value))
watch([status,date,dine,search,quick],()=>page.value=1)
function csv(){
 const data=[['取餐号','下单日期','时间','桌号','菜品','金额（元）','状态','送达后厨','备注'],...rows.value.map(o=>[o.pickupNo,day(o.createdAt),clock(o.createdAt),tableLabel(o),o.items.map(i=>i.name+' ×'+netQty(i)).join('、'),yuan(o.totalFen),statuses[o.status],duration(o),o.remark])]
 const text=data.map(row=>row.map(x=>'"'+x.replace(/^([=+@\-\t\r])/,"'$1").replaceAll('"','""')+'"').join(',')).join('\r\n')
 download('订单.csv',new Blob(['\ufeff',text],{type:'text/csv;charset=utf-8'}))
}
function open(o:Order){s.detail=o.orderNo}
</script>
<template><section class="stack">
<div class="filters"><el-date-picker type="date" value-format="YYYYMMDD" v-model="date" placeholder="全部日期"/>
<el-select v-model="status" clearable placeholder="全部状态" @change="quick='全部'"><el-option v-for="(label,key) in statuses" :key="key" :label="label" :value="key"/></el-select>
<el-select v-model="dine" clearable placeholder="堂食 / 打包"><el-option label="堂食" value="dine_in"/><el-option label="打包" value="takeaway"/></el-select>
<el-input clearable v-model="search" placeholder="取餐号或桌号"/><el-button @click="csv">导出 CSV</el-button></div>
<div class="filters"><button v-for="(list,label) in groups" :key="label" class="chip" :class="{selected:quick===label}" @click="quick=String(label);status=''">{{label}} {{list.length}}</button></div>
<el-table :data="rows.slice((page-1)*20,page*20)" @row-click="open" empty-text="暂无订单">
<el-table-column label="取餐号" width="82"><template #default="{row}"><h2>{{row.pickupNo}}</h2></template></el-table-column>
<el-table-column label="下单时间" width="108"><template #default="{row}">{{clock(row.createdAt)}}</template></el-table-column>
<el-table-column label="桌号" width="90"><template #default="{row}">{{tableLabel(row)}}</template></el-table-column>
<el-table-column label="菜品" min-width="170" show-overflow-tooltip><template #default="{row}">{{summary(row)}}</template></el-table-column>
<el-table-column label="金额" width="100"><template #default="{row}">{{formatPrice(row.totalFen)}}</template></el-table-column>
<el-table-column label="状态" width="126"><template #default="{row}"><StatusTag :status="row.status"/></template></el-table-column>
<el-table-column label="送达后厨" width="120"><template #default="{row}"><span :class="(delivery(row)??0)>60?'red':(delivery(row)??0)>=5?'muted':''">{{duration(row)}}</span></template></el-table-column>
<el-table-column width="70"><template #default><button>详情</button></template></el-table-column>
</el-table>
<el-pagination layout="prev,pager,next" v-model:current-page="page" :page-size="20" :total="rows.length"/>
</section></template>
