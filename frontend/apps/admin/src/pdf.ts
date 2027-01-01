import QRCode from 'qrcode'
import {css,download} from './utils'
export function qr(id:string){
 return QRCode.toDataURL(location.origin+'/?t='+encodeURIComponent(id),{errorCorrectionLevel:'M',margin:4,width:1024,color:{dark:css('ink'),light:css('paper-raised')}})
}
export const label=(id:string)=>id==='takeaway'?'打包码':id+' 桌'
export async function sign(id:string,name:string,code:string){
 const image=new Image()
 image.src=code
 await Promise.all([image.decode(),document.fonts.ready])
 // Twelve pixels per millimetre keeps the A6 export above 300 dpi.
 const canvas=document.createElement('canvas')
 canvas.width=1260;canvas.height=1776
 const ctx=canvas.getContext('2d')!
 const unit=12
 ctx.scale(unit,unit)
 function text(value:string,x:number,y:number,pt:number,serif=true,color='ink',width=93){
 ctx.textAlign='center';ctx.textBaseline='middle'
 ctx.font=(serif?'600 ':'400 ')+(pt*25.4/72)+'px '+css(serif?'font-serif':'font-sans')
 ctx.fillStyle=css(color);ctx.fillText(value,x,y,width)
 }
 ctx.fillStyle=css('paper');ctx.fillRect(0,0,105,148)
 ctx.fillStyle=css('cinnabar');ctx.beginPath();ctx.roundRect(7,7,24,24,.8);ctx.fill()
 Array.from(name.trim()).slice(0,4).forEach((v,i)=>text(v,i<2?24.4:13.6,i%2?24.5:13.5,27,true,'paper-raised'))
 text(id==='takeaway'?'打包':id,80,19,36,true,'ink',35)
 text(name,52.5,36,22)
 ctx.fillStyle=css('line-strong');ctx.fillRect(32.5,42,40,.3)
 ctx.fillStyle=css('paper-raised');ctx.lineWidth=.3;ctx.strokeStyle=css('line');ctx.beginPath();ctx.roundRect(23.5,46,58,58,3);ctx.fill();ctx.stroke()
 ctx.imageSmoothingEnabled=false;ctx.drawImage(image,27.5,50,50,50)
 text('微信扫一扫 · 坐下就能点',52.5,111,11,false)
 text('不知道吃什么？扫码后问问'+name,52.5,118,9,false,'ink-2')
 text('— 也可以切换长辈模式，大字好认 —',52.5,128,9,false,'ink-2')
 text(label(id),52.5,139,12)
 return canvas
}
export async function pdf(ids:string[],name:string){
 const {jsPDF}=await import('jspdf')
 const doc=new jsPDF({unit:'mm',format:'a4',compress:true})
 for(const [i,id] of ids.entries()){
 const slot=i%4
 if(i&&slot===0)doc.addPage()
 const x=slot%2*105,y=Math.floor(slot/2)*148+.5
 const canvas=await sign(id,name,await qr(id))
 doc.addImage(canvas,'PNG',x,y,105,148,undefined,'FAST')
 // Keep the QR modules vector-sharp at every print scale.
 const matrix=QRCode.create(location.origin+'/?t='+encodeURIComponent(id),{errorCorrectionLevel:'M'}).modules
 const cell=50/(matrix.size+8),qx=x+27.5,qy=y+50
 doc.setFillColor(css('paper-raised'));doc.rect(qx,qy,50,50,'F')
 doc.setFillColor(css('ink'))
 for(let row=0;row<matrix.size;row++)for(let col=0;col<matrix.size;col++)if(matrix.get(row,col))doc.rect(qx+(col+4)*cell,qy+(row+4)*cell,cell,cell,'F')
 doc.setDrawColor(css('ink-2'));doc.setLineWidth(.12)
 for(const dx of [0,105])for(const dy of [0,148]){
 doc.line(x+dx,y+dy,x+dx+(dx?-3:3),y+dy)
 doc.line(x+dx,y+dy,x+dx,y+dy+(dy?-3:3))
 }
 }
 doc.save('全部桌牌.pdf')
}
export async function zip(ids:string[]){
 const {default:JSZip}=await import('jszip')
 const zip=new JSZip()
 for(const id of ids)zip.file(id+'.png',(await qr(id)).split(',')[1],{base64:true})
 download('桌码.zip',await zip.generateAsync({type:'blob'}))
}
