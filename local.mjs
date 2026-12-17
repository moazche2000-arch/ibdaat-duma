import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import worker from './dist/server/index.js'
export function database(file=':memory:'){
  const db=new DatabaseSync(file)
  if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get())db.exec(readFileSync('drizzle/0000.sql','utf8'))
  if(!db.prepare("PRAGMA table_info(users)").all().some(c=>c.name==='is_admin'))db.exec(readFileSync('drizzle/0001_admin.sql','utf8'))
  return {
    prepare(q){
      const st=db.prepare(q)
      let values=[]
      return {bind(...args){values=args;return this},first:()=>st.get(...values),run:()=>st.run(...values),all:()=>({results:st.all(...values)})}
    },
    batch(statements){
      db.exec('BEGIN')
      try{const r=statements.map(s=>s.all());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}
    }
  }
}
if(import.meta.main){
  const DB=database(process.env.DB_FILE||'local.sqlite')
  const ADMIN_HASH=process.env.ADMIN_HASH
  if(!ADMIN_HASH)throw Error('Set ADMIN_HASH')
  createServer(async(req,res)=>{
    const data=[]
    for await(const chunk of req)data.push(chunk)
    const headers=new Headers(req.headers)
    headers.delete('cf-connecting-ip')
    const request=new Request((headers.get('x-forwarded-proto')||'http')+'://'+headers.get('host')+req.url,
      {method:req.method,headers,body:data.length?Buffer.concat(data):undefined})
    const response=await worker.fetch(request,{DB,ADMIN_HASH})
    res.writeHead(response.status,Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  }).listen(Number(process.env.PORT||3000),'0.0.0.0')
}
