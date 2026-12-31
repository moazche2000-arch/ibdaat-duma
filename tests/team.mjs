import test from 'node:test'
import assert from 'node:assert/strict'
import {pbkdf2Sync,randomBytes} from 'node:crypto'
import worker from '../dist/server/index.js'
import {database} from '../local.mjs'
import {calculate,defaults,normalize,validateConfig,upgradeRates} from '../pricing.mjs'

function expectedPaper(size,sheets){
  if(size===45)return defaults[45].paper[250]*defaults[45].factor*sheets/100
  return defaults.rawPaper[250]*sheets/({100:100,50:200,33:300}[size])
}
const order={size:50,count:2500,perSheet:1,weight:250,points:0,printing:1,silver:0,varnish:0,mold:false}
test('use the entered sheet count even when rounding capacity would cross a pricing tier',()=>{
  const {perSheet,...base}=order
  for(const size of [50,33,45,100]){
    for(const [sheetCount,capacity,billed] of [[1,2500,1000],[500,5,1000],[1000,3,1000],[1001,3,2000],[2500,1,3000]]){
      const normalized=normalize({...base,size,sheetCount},defaults)
      assert.equal(normalized.perSheet,capacity)
      const actual=calculate(normalized,defaults)
      assert.equal(actual.actual,sheetCount)
      assert.equal(actual.billed,billed)
      assert.equal(actual.costs.paper,expectedPaper(size,sheetCount))
    }
    const byCapacity=normalize({...order,size,perSheet:5},defaults)
    assert.deepEqual(normalize({...base,size,sheetCount:500},defaults),byCapacity)
  }
  for(const sheetCount of [0,-2,1.5,null,undefined,1e9]){
    assert.throws(()=>normalize({...base,sheetCount},defaults))
  }
  assert.throws(()=>normalize({...order,sheetCount:5},defaults))
})
test('use actual sheets for paper and full thousands for printing and cutting',()=>{
  for(const [count,perSheet,expected] of [[1,1,1000],[999,1,1000],[1000,1,1000],[1001,1,2000],[2000,1,2000],[2500,1,3000],[2500,3,1000],[4001,2,3000]]){
    for(const size of [50,33,45,100]){
      const r=calculate({...order,size,count,perSheet},defaults)
      assert.equal(r.billed,expected)
      const c=defaults[size],lots=expected/1000
      assert.equal(r.costs.printing,c.printFirst+(lots-1)*c.printNext+(lots>1?c.printFixed:0))
      assert.equal(r.costs.cutting,c.cutFirst+(lots-1)*c.cutNext+(lots>1?c.cutFixed:0))
      assert.equal(r.costs.paper,expectedPaper(size,Math.ceil(count/perSheet)))
    }
  }
})
test('lamination uses actual sheets, varnish uses billed sheets and die is charged once',()=>{
  const r=calculate({...order,printing:3,silver:3,varnish:1,mold:true,points:1},defaults)
  const c=defaults[50]
  assert.equal(r.costs.silver,c.silver*5000)
  assert.equal(r.costs.varnish,c.varnish*3000)
  assert.equal(r.costs.glue,c.glue[1]*2500)
  assert.equal(r.costs.mold,c.mold)
  assert.equal(r.costs.printing,2*(c.printFirst+2*c.printNext+c.printFixed))
  assert.throws(()=>normalize({...order,count:0},defaults))
  assert.throws(()=>normalize({...order,weight:999},defaults))
  const edited=structuredClone(defaults)
  edited[50].minMargin=edited[50].normalMargin+1
  assert.throws(()=>validateConfig(edited))
})
test('charge actual sheets per laminated face and the selected glue rate per box',()=>{
  const {perSheet,...spec}=order
  for(const size of [50,33,45,100]){
    const c=defaults[size]
    for(const [qty,actual] of [[{sheetCount:1},1],[{sheetCount:1000},1000],[{sheetCount:1001},1001],[{sheetCount:2500},2500],[{perSheet:3},834]]){
      for(const [silver,faces] of [[0,0],[1,1],[2,1],[3,2]]){
        for(const points of [0,...Object.keys(c.glue).map(Number)]){
          const item=normalize({...spec,...qty,size,silver,points},defaults)
          const r=calculate(item,defaults)
          const glueRate=points?c.glue[points]:0
          assert.equal(r.actual,actual)
          assert.equal(r.costs.silver,c.silver*actual*faces)
          assert.equal(r.costs.glue,glueRate*spec.count)
          assert.deepEqual(r.rates,{silver:c.silver,glue:glueRate})
          const baseline=calculate({...item,silver:0,points:0},defaults)
          assert.ok(Math.abs(r.total-baseline.total-c.silver*actual*faces-glueRate*spec.count)<1e-8)
        }
      }
    }
  }
})
test('registration, approval, persistent session, privacy, synchronization and revocation',async()=>{
  const password=randomBytes(15).toString('hex'),salt=randomBytes(16)
  const env={DB:database(),ADMIN_HASH:salt.toString('hex')+':'+pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex')}
  function device(){
    let cookie=''
    return async(path,body={},status=200)=>{
      const req=new Request('https://local.test/api/'+path,{method:'POST',headers:{Cookie:cookie,'content-type':'application/json'},body:JSON.stringify(body)})
      const res=await worker.fetch(req,env)
      const data=await res.json()
      assert.equal(res.status,status,path+' '+(data.error||''))
      if(res.headers.has('set-cookie')){
        const header=res.headers.get('set-cookie')
        assert.match(header,/HttpOnly; Secure; SameSite=Strict; Max-Age=/)
        cookie=header.split(';')[0]
      }
      return data
    }
  }
  // Simulate a live two-size installation with edited prices and custom options.
  const legacy=structuredClone({
    50:{...defaults[50],paper:defaults.rawPaper,factor:0.5},
    100:{...defaults[100],paper:{...defaults.rawPaper,250:987},factor:1}
  })
  legacy[50].paper[275]=88
  legacy[50].glue[7]=0.27
  legacy[50].cutFirst+=40
  env.DB.prepare('INSERT INTO pricing VALUES(1,1,?,?)').bind(JSON.stringify(legacy),'{}').run()
  const a=device(),b=device(),c=device()
  const user={name:'موظف',password}
  assert.equal((await worker.fetch(new Request('https://local.test/'),env)).status,404)
  assert.equal((await worker.fetch(new Request('https://local.test/client/'),env)).status,401)
  await b('register',{name:'Doma',password},400)
  await b('register',{...user,admin:true,active:1})
  await b('login',user,403)
  await b('quote',{order},401)
  await a('login',{name:'Doma',password})
  assert.equal((await a('users')).rows[0].active,-1)
  assert.equal((await a('me')).owner,true)
  await a('grant-admin',user,409)
  await a('revoke-admin',{name:'dOmA'},400)
  await a('approve',{name:user.name})
  await b('login',user)
  await c('login',user)
  assert.equal((await b('me')).admin,false)
  const large={...order,size:100}
  const largeBySheets={...large,perSheet:undefined,sheetCount:2500}
  assert.deepEqual(Object.keys((await a('me')).choices),['33','45','50','100'])
  assert.deepEqual(Object.keys((await b('me')).choices),['33','45','50'])
  const largeResult=(await a('quote',{order:large})).result
  assert.equal(largeResult.billed,3000)
  for(const item of [large,largeBySheets]){
    const denied=await b('quote',{order:item,admin:true},403)
    assert.deepEqual(Object.keys(denied),['error'])
  }
  for(const path of ['rates','rates-save','users','approve','create','password','block','unblock','reject','special'])await b(path,{admin:true},403)
  const {rates,version}=await a('rates')
  assert.deepEqual((await a('me')).sizes,[50,33,45,100])
  assert.deepEqual((await b('me')).sizes,[50,33,45])
  assert.deepEqual(rates[45],legacy[50])
  assert.deepEqual(rates.rawPaper,legacy[50].paper)
  assert.deepEqual(rates[33],rates[50])
  assert.deepEqual(Object.keys((await b('quote',{order:{...order,size:33}})).result),['normal','minimum'])
  assert.deepEqual(Object.keys(await b('me')).sort(),['admin','choices','name','owner','release','sizes','version'])
  assert.equal(largeResult.costs.paper,legacy[50].paper[250]*25)
  await a('rates-save',{rates:legacy,version},409)
  const small={...order,size:45}
  const custom={...small,weight:275,points:7,printing:3,silver:3,varnish:2,mold:true}
  const first=(await a('quote',{order:custom})).result
  assert.equal(first.costs.paper,88/2*2500/100)
  assert.deepEqual(first,(await a('quote',{order:{...custom,size:50}})).result)
  const old=await b('quote',{order})
  assert.deepEqual(await b('quote',{order:small}),old)
  assert.deepEqual(Object.keys(old.result),['normal','minimum'])
  await b('grant-admin',{name:user.name,owner:true},403)
  await a('grant-admin',{name:user.name})
  assert.equal((await b('me')).admin,true)
  assert.deepEqual(Object.keys((await b('me')).choices),['33','45','50','100'])
  assert.deepEqual((await b('quote',{order:largeBySheets})).result,largeResult)
  assert.equal((await c('me')).owner,false)
  assert.equal((await c('users')).rows.find(row=>row.name===user.name).admin,1)
  const privileged=(await b('quote',{order})).result
  assert.equal(privileged.actual,2500)
  assert.equal(privileged.billed,3000)
  assert.deepEqual((await b('rates')).rates,rates)
  await b('grant-admin',{name:'Someone'},403)
  await b('revoke-admin',user,403)
  await b('block',{name:'Doma'},400)
  await b('password',{name:'Doma',password},403)
  await a('block',user,403)
  await a('revoke-admin',user)
  await b('quote',{order:large},403)
  await c('quote',{order:largeBySheets},403)
  assert.deepEqual(Object.keys((await c('me')).choices),['33','45','50'])
  await b('rates',{},403)
  assert.equal((await c('me')).admin,false)
  assert.deepEqual((await c('quote',{order})).result,old.result)
  rates.rawPaper[250]+=50
  rates.rawPaper[375]=150
  rates[33].cutFirst+=37
  rates[33].glue[7]=0.91
  await a('rates-save',{rates,version})
  await a('rates-save',{rates,version},409)
  const next=await b('quote',{order})
  assert.ok(next.result.minimum>old.result.minimum)
  assert.equal((await c('me')).version,next.version)
  assert.deepEqual((await b('quote',{order:small})).result,old.result)
  const pair={minimum:8.5,normal:12}
  await a('special',{order,pair,version:next.version})
  assert.deepEqual((await b('quote',{order})).result,pair)
  assert.deepEqual((await b('quote',{order:small})).result,old.result)
  const editing=await a('rates')
  editing.rates[45].paper[250]=320
  editing.rates[45].glue[7]=1
  editing.rates[45].paper[325]=165
  const saved=await a('rates-save',editing)
  const after=(await a('rates')).rates
  assert.deepEqual(after[50],rates[50])
  assert.deepEqual(after[33],rates[33])
  assert.equal(after[50].glue[7],0.27)
  assert.equal(after[33].cutFirst,after[50].cutFirst+37)
  const staff=await b('me')
  assert(!staff.choices[45].weights.includes('375'))
  assert(!staff.choices[100])
  for(const [size,amount] of [[100,150],[50,75],[33,50]]){
    const sample={...order,size,weight:375,count:100}
    assert.equal((await a('quote',{order:sample})).result.costs.paper,amount)
    if(size!==100){
      assert(staff.choices[size].weights.includes('375'))
      assert.deepEqual(Object.keys((await b('quote',{order:sample})).result),['normal','minimum'])
    }
  }
  assert.equal((await a('quote',{order:{...order,size:33}})).result.manual,false)
  assert.deepEqual(after[100],rates[100])
  assert.equal(after[45].glue[7],1)
  assert.equal((await a('quote',{order:small})).result.costs.paper,4000)
  const options=(await b('me')).choices
  assert(options[45].weights.includes('325')&&!options[50].weights.includes('325'))
  assert.deepEqual((await b('quote',{order})).result,pair)
  const ownPair={minimum:3,normal:4}
  await a('special',{order:small,pair:ownPair,version:saved.version})
  assert.deepEqual((await b('quote',{order:small})).result,ownPair)
  assert.deepEqual((await b('quote',{order})).result,pair)
  const direct={...order,sheetCount:2500}
  delete direct.perSheet
  assert.deepEqual((await b('quote',{order:direct})).result,pair)
  const different={...direct,sheetCount:1001}
  assert.equal((await a('quote',{order:different})).result.billed,2000)
  assert.deepEqual(Object.keys((await b('quote',{order:different})).result),['normal','minimum'])
  assert.equal((await a('quote',{order})).result.normal,12)
  for(const path of ['save','records','remove','create'])await a(path,user,404)
  await a('password',user,403)
  await a('block',{name:user.name})
  await a('grant-admin',user,409)
  await b('me',{},401)
  await c('quote',{order},401)
  await b('login',user,403)
  await b('register',user,400)
  await a('block',{name:'doma'},400)
  await a('unblock',{name:user.name})
  await c('me',{},401)
  await b('login',user)
  const rejected={name:'موظف آخر',password}
  await c('register',rejected)
  await a('reject',rejected)
  await a('unblock',rejected,409)
  await c('login',rejected,403)
  await a('logout')
  await a('me',{},401)
})
test('64 × 45 starts with independent default paper and glue tables and half paper cost',()=>{
  assert.deepEqual(defaults[45],{...defaults[50],paper:defaults.rawPaper,factor:0.5})
  assert.notEqual(defaults[45].paper,defaults.rawPaper)
  assert.notEqual(defaults[45].glue,defaults[50].glue)
  assert.equal(defaults[45].factor,0.5)
})
test('default markups on all sizes use the unit cost',()=>{
  for(const size of [50,33,45,100]){
    const r=calculate({...order,size},defaults)
    assert.equal(defaults[size].minMargin,10)
    assert.equal(defaults[size].normalMargin,20)
    assert.equal(r.minimum,Math.ceil(r.unit*110-1e-9)/100)
    assert.equal(r.normal,Math.ceil(r.unit*120-1e-9)/100)
  }
})

test('three-size upgrade preserves 64 × 45 and enforces the shared paper divisors',()=>{
  const old=structuredClone({
    50:{...defaults[50],cutFirst:413,paper:{...defaults.rawPaper,250:101},factor:0.5},
    100:{...defaults[100],paper:{...defaults.rawPaper,250:551},factor:1},
    45:{...defaults[45],paper:{...defaults[45].paper,250:72},factor:0.72}
  })
  const config=upgradeRates(old)
  assert.deepEqual(config[45],old[45])
  assert.deepEqual(config[33],config[50])
  assert.notEqual(config[33].glue,config[50].glue)
  config[33].factor=9
  config[33].paper={250:39}
  const saved=validateConfig(config)
  assert(!('factor' in saved[33]||'paper' in saved[33]))
  assert.deepEqual(upgradeRates(saved),saved)
  for(const size of [100,50,33,45]){
    const r=calculate({...order,size,count:1001},saved)
    const expected=size===45?72*0.72*1001/100:101*1001/({100:100,50:200,33:300}[size])
    assert.equal(r.costs.paper,expected)
    assert.equal(r.billed,2000)
  }
  saved.rawPaper[250]=-1
  assert.throws(()=>validateConfig(saved))
})
