import { createServer } from 'vite'
const servers=[]
async function close(){
  await Promise.all(servers.map(server=>server.close()))
}
try{
  const proxy={}
  for (const [name,port] of [['kds',5174],['admin',5175],['customer',5176]]){
    const server=await createServer({root:'apps/'+name,server:{port,strictPort:true,proxy:name==='customer'?proxy:undefined}})
    servers.push(server)
    await server.listen()
    proxy['^/'+name+'(?:/|$|[?])']={target:'http://localhost:'+port,ws:true}
  }
  console.log('http://localhost:5176/?t=A3   /kds/start   /admin/login')
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,close)
}catch(error){await close();throw error}
