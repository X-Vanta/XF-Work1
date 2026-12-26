import {css} from '../utils'
export function options(days:string[],values:number[]){
 const ink=css('ink'),axis=css('ink-2'),line=css('line'),primary=css('cinnabar')
 return {
 grid:{left:54,right:20,top:24,bottom:32},
 xAxis:{type:'category',data:days,axisTick:{show:false},axisLabel:{color:axis},axisLine:{lineStyle:{color:css('line-strong')}}},
 yAxis:{type:'value',axisLabel:{formatter:'¥{value}',color:axis},splitLine:{lineStyle:{type:'dashed',color:line}}},
 series:[{type:'line',name:'营业额',data:values.map((value,i)=>({value,itemStyle:{color:i===values.length-1?primary:ink}})),symbol:'circle',symbolSize:6,smooth:.3,lineStyle:{color:ink,width:2},areaStyle:{color:ink,opacity:.06}}],
 tooltip:{trigger:'axis',backgroundColor:css('paper-raised'),borderColor:line,textStyle:{color:ink,fontFamily:css('font-serif')}}
 }
}