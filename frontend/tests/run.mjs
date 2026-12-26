import {preview} from '../scripts/preview.mjs'
const server=await preview()
try{await import('./three-end.mjs')}finally{await new Promise(ok=>server.close(ok))}
