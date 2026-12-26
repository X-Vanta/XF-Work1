import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
const workspace=fileURLToPath(new URL('../',import.meta.url))
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp','.json':'application/json'}
export function preview(port=5173){
 const server=createServer(async(req,res)=>{
  try{
   const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
   const mount=path.match(/^\/(admin|kds)(?=\/|$)/)
   const dir=resolve(workspace,'apps',mount?.[1]??'customer','dist')
   const route=path.slice(mount?.[0].length??0)
   const file=resolve(dir,extname(route)?'.'+route:'index.html')
   if(!file.startsWith(dir+sep)||route.includes('\\'))throw Error()
   const bytes=await readFile(file)
   res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'})
   res.end(req.method==='HEAD'?undefined:bytes)
  }catch{res.writeHead(404);res.end()}
 })
 return new Promise((ok,fail)=>server.once('error',fail).listen(port,'localhost',()=>ok(server)))
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
 await preview()
 console.log('http://localhost:5173/?t=A3   /kds/start   /admin/login')
}
