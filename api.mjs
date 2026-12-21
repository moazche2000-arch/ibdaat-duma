import {check,defaults,sheetSizes,smallSheetRates,validateConfig,normalize,calculate,fixedPrices} from './pricing.mjs'
const enc=new TextEncoder()
const hex=buf=>Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('')
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)))
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)))
async function verifier(password,salt=random(16)){
  const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits'])
  const data=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:100000,
    salt:Uint8Array.from(salt.match(/../g),n=>parseInt(n,16))},key,256)
  return salt+':'+hex(data)
}
const lifetime=365*24*3600
const loginError='اسم المستخدم أو كلمة السر غير صحيحة'
const expired='سجّل الدخول للمتابعة'
const baseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
export async function api(req,env){
  const headers=new Headers(baseHeaders)
  const reply=(data,status=200)=>Response.json(data,{status,headers})
  try{
    const url=new URL(req.url), path=url.pathname.slice(5)
    check(req.method==='POST'&&req.headers.get('content-type')==='application/json', 'طلب غير صالح',403)
    const origin=req.headers.get('origin')
    check(!origin||origin===url.origin,'طلب غير مسموح',403)
    const raw=await req.text()
    check(raw.length<32000)
    const body=JSON.parse(raw)
    check(body&&typeof body==='object')
    const now=Date.now(), db=env.DB
    const sql=(q,...args)=>args.length?db.prepare(q).bind(...args):db.prepare(q)
    const one=(...args)=>sql(...args).first()
    const run=(...args)=>sql(...args).run()
    const list=async(...args)=>(await sql(...args).all()).results
    const cookie=(id,age=lifetime)=>headers.set('Set-Cookie','__Host-duma='+id+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age)
    const token=req.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-duma=([a-f0-9]{64})(?:;|$)/)?.[1]
    const key=token?await digest(token):null
    if(path==='login'||path==='register'){
      const name=String(body.name||'').trim(), password=body.password
      check(name.length<=50&&typeof password==='string'&&password.length<=256,loginError)
      check(/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(env.ADMIN_HASH),'لم يتم إعداد حساب الإدارة',503)
      const ip=await digest(req.headers.get('cf-connecting-ip')||'local')
      const limit=await one('INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN until_ms<? THEN 1 ELSE n+1 END,until_ms=CASE WHEN until_ms<? THEN excluded.until_ms ELSE until_ms END RETURNING n',ip,now+120000,now,now)
      check(limit.n<=12,'محاولات كثيرة. حاول بعد دقيقتين',429)
      await run("INSERT OR IGNORE INTO users(name,verifier) VALUES('Doma',?)",env.ADMIN_HASH)
      if(path==='register'){
        check(/^[\p{L}\p{N}_. -]{2,40}$/u.test(name),'أدخل اسمًا صالحًا من حرفين على الأقل')
        check(password.length>=8&&password.length<=128,'كلمة السر من 8 إلى 128 رمزًا')
        check(name.toLowerCase()!=='doma','الاسم محجوز')
        const created=await one('INSERT OR IGNORE INTO users(name,verifier,active) VALUES(?,?,-1) RETURNING name',name,await verifier(password))
        check(created,'الاسم مستخدم أو الطلب موجود بالفعل')
        return reply({pending:true})
      }
      const user=await one('SELECT * FROM users WHERE name=?',name)
      const expected=user?.verifier||env.ADMIN_HASH
      const got=await verifier(password,expected.split(':')[0])
      let diff=0
      for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^got.charCodeAt(i)
      check(diff===0&&user,loginError,401)
      check(user.active===1,user.active===-1?'طلبك قيد المراجعة. انتظر موافقة المدير.':user.active===-2?'رفض المدير طلب التسجيل.':'الحساب محظور. راجع المدير.',403)
      const id=random(32)
      await db.batch([
        sql('DELETE FROM attempts WHERE key=? OR until_ms<?',ip,now),
        sql('DELETE FROM sessions WHERE expires<=? OR token=?',now,key),
        sql('INSERT INTO sessions VALUES(?,?,?)',await digest(id),user.name,now+lifetime*1000),
        sql('INSERT OR IGNORE INTO pricing VALUES(1,1,?,?)',JSON.stringify(defaults),'{}')
      ])
      cookie(id)
      return reply({ok:true})
    }
    if(path==='logout'){
      if(key)await run('DELETE FROM sessions WHERE token=?',key)
      cookie('',0)
      return reply({ok:true})
    }
    check(key,expired,401)
    const row=await one('SELECT users.name,users.is_admin,expires,version,rates,specials FROM sessions JOIN users ON users.name=sessions.name JOIN pricing ON pricing.id=1 WHERE token=? AND expires>? AND active=1',key,now)
    check(row,expired,401)
    if(row.expires-now<lifetime*900){
      await run('UPDATE sessions SET expires=? WHERE token=?',now+lifetime*1000,key)
      cookie(token)
    }
    const {name,version}=row,owner=name==='Doma',admin=owner||row.is_admin===1
    const allowedSizes=admin?sheetSizes:[50,45]
    const rates=JSON.parse(row.rates),specials=JSON.parse(row.specials)
    // Older price lists have two sizes. Snapshot the saved 70 × 50 rates
    // before applying edits. All pricing writes persist the three sizes.
    if(!rates[45])rates[45]=smallSheetRates(rates[50])
    if(path==='me'){
      const choices={}
      for(const size of allowedSizes)choices[size]={weights:Object.keys(rates[size].paper),points:Object.keys(rates[size].glue)}
      return reply({name,admin,owner,version,choices,sizes:allowedSizes,release:env.RELEASE})
    }
    if(path==='quote'){
      check(allowedSizes.includes(body.order?.size),'هذا المقاس غير متاح لحسابك',403)
      const order=normalize(body.order,rates)
      const result=calculate(order,rates,specials[JSON.stringify(order)])
      return reply({version,result:admin?result:{normal:result.normal,minimum:result.minimum}})
    }
    check(admin,'صلاحية المدير مطلوبة',403)
    if(path==='rates')return reply({version,rates,defaults})
    if(path==='rates-save'||path==='special'){
      check(body.version===version,'تغيّرت الأسعار. أعد فتح النافذة ثم حاول مجددًا',409)
      let next=rates
      if(path==='rates-save'){
        check(body.rates?.[45],'تحدّثت المقاسات. أعد فتح إعدادات الأسعار ثم حاول مجددًا',409)
        next=validateConfig(body.rates)
      }
      else{
        const k=JSON.stringify(normalize(body.order,rates))
        if(body.pair===null)delete specials[k]
        else specials[k]=fixedPrices(body.pair)
      }
      check(JSON.stringify(specials).length<500000,'بلغت حد الأسعار الخاصة')
      const changed=await one('UPDATE pricing SET rates=?,specials=?,version=version+1 WHERE id=1 AND version=? RETURNING version',JSON.stringify(next),JSON.stringify(specials),version)
      check(changed,'تغيّرت الأسعار، حاول مجددًا',409)
      return reply(changed)
    }
    if(path==='users')return reply({rows:await list("SELECT name,active,(name='Doma' OR is_admin=1) AS admin FROM users ORDER BY active=-1 DESC,admin DESC,name")})
    const target=String(body.name||'').trim()
    check(/^[\p{L}\p{N}_. -]{2,40}$/u.test(target),'أدخل اسم مستخدم صالحًا')
    if(path==='grant-admin'||path==='revoke-admin'){
      check(owner,'تعديل صلاحيات الإدارة متاح للمدير الرئيسي فقط',403)
      check(target.toLowerCase()!=='doma','لا يمكن تغيير صلاحية المدير الرئيسي')
      const role=path==='grant-admin'?1:0
      const changed=await one("UPDATE users SET is_admin=? WHERE name=? AND name<>'Doma' AND active=1 AND is_admin=? RETURNING name",role,target,1-role)
      check(changed,'تأكد من حالة الحساب وصلاحيته ثم أعد المحاولة',409)
      return reply({ok:true})
    }
    if(path==='password'){
      check(target===name,'يمكنك تغيير كلمة سر حسابك فقط',403)
      check(typeof body.password==='string'&&body.password.length>=8&&body.password.length<=128,'أدخل كلمة سر من 8 إلى 128 رمزًا')
      const value=await verifier(body.password)
      await db.batch([sql('UPDATE users SET verifier=? WHERE name=?',value,name),
        sql('DELETE FROM sessions WHERE name=?',name)])
      return reply({ok:true})
    }
    // Pending (-1) and rejected (-2) are distinct from blocked (0).
    const transitions={approve:[-1,1],reject:[-1,-2],block:[1,0],unblock:[0,1]}
    if(Object.hasOwn(transitions,path)){
      const user=await one('SELECT name,is_admin FROM users WHERE name=?',target)
      check(user&&user.name!=='Doma')
      check(!user.is_admin,'يجب سحب صلاحية الإدارة أولًا',403)
      const [from,to]=transitions[path]
      const statements=[sql('UPDATE users SET active=? WHERE name=? AND active=? AND is_admin=0 RETURNING name',to,user.name,from)]
      if(path==='block')statements.push(sql('DELETE FROM sessions WHERE name=? AND EXISTS (SELECT 1 FROM users WHERE name=? AND active=0 AND is_admin=0)',user.name,user.name))
      const [changed]=await db.batch(statements)
      check(changed.results?.length===1,'تغيّرت حالة الحساب، أعد فتح الحسابات',409)
      return reply({ok:true})
    }
    return reply({error:'غير موجود'},404)
  }catch(e){
    if(e.status)return reply({error:e.message},e.status)
    if(e instanceof SyntaxError)return reply({error:'طلب غير صالح'},400)
    console.error('Server failure',e.name,e.message?.split(':')[0])
    return reply({error:'تعذر تنفيذ العملية، حاول مجددًا'},500)
  }
}
