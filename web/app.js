'use strict'
const $=id=>document.getElementById(id)
const show=(id,visible=true)=>$(id).hidden=!visible
const escapeText=s=>String(s).replace(/[&<>"']/g,x=>'&#'+x.charCodeAt(0)+';')
const fmt=(n,d=2)=>n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})
const sizeLabel=n=>n===45?'64 × 45':'70 × '+n
const money=n=>fmt(n)+' ر.س'
const digits=s=>s.replace(/[٠-٩۰-۹]/g,x=>String(x.charCodeAt(0)&15)).replace(/[,٬ ]/g,'')
const num=id=>Number(digits($(id).value))
const finish={printing:'الطباعة',silver:'السولفان',varnish:'الورنيش'}
const sides=['بدون','داخلي','خارجي','الوجهين']
let me,size=50,drafts={},result,seq=0,timer,toastTimer,polling=false,connected=false
function notify(text){
  const box=$('toast')
  ;($('modal').open?$('modal'):document.body).appendChild(box)
  box.textContent=text
  show('toast')
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>show('toast',false),3300)
}
function modal(title,html){
  $('caption').textContent=title
  $('panel').innerHTML=html
  if(!$('modal').open)$('modal').showModal()
  $('modal').scrollTop=0
}
function closeModal(){
  $('modal').close()
  $('panel').innerHTML=''
  show('toast',false)
}
$('close').onclick=closeModal
const handle=fn=>async event=>{
  event?.preventDefault()
  const b=event?.submitter
  if(b)b.disabled=true
  try{await fn(event)}catch(e){if(e.name!=='AbortError')notify(e.message)}
  finally{if(b)b.disabled=false}
}
function signedOut(){
  if(location.pathname==='/client/')return location.replace('/mobile')
  seq++
  me=null
  drafts={}
  result=null
  size=50
  clearTimeout(timer)
  closeModal()
  $('login').reset()
  $('order').reset()
  $('details').innerHTML=$('quote').innerHTML=$('error').innerHTML=''
  show('workspace',false)
  show('loading',false)
  show('gate')
}
async function api(path,body={}){
  const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),9000)
  try{
    const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:ctrl.signal})
    const data=await response.json()
    if(!response.ok){
      if(response.status===401&&path!=='login')signedOut()
      throw Object.assign(new Error(data.error),{server:true})
    }
    return data
  }catch(e){
    if(e.server)throw e
    throw new Error('تعذّر الاتصال بالخادم. تحقق من الإنترنت.')
  }finally{clearTimeout(timeout)}
}
$('reveal').onclick=()=>{
  const input=$('login').elements.password
  const hide=input.type==='text'
  input.type=hide?'password':'text'
  $('reveal').textContent=hide?'إظهار':'إخفاء'
}
$('login').onsubmit=handle(async e=>{
  $('error').textContent=''
  try{
    await api('login',Object.fromEntries(new FormData(e.target)))
    e.target.reset()
    if(e.target.elements.password.type==='text')$('reveal').click()
    await start()
  }catch(error){$('error').textContent=error.message}
})
$('exit').onclick=handle(async()=>{await api('logout');signedOut()})
const options=[
  ['printing1','طباعة داخلية'],['printing2','طباعة خارجية'],
  ['silver1','سولفان داخلي'],['silver2','سولفان خارجي'],
  ['varnish1','ورنيش داخلي'],['varnish2','ورنيش خارجي'],['mold','قالب جديد']
]
$('finishing').innerHTML=options.map(([id,label])=>
  '<label class="row"><span>'+label+'</span><input role="switch" type="checkbox" id="'+id+'"></label>').join('')
let quantitySource='perSheet'
function order(){
  const data={size,count:num('count'),[quantitySource]:num(quantitySource),weight:num('weight'),points:num('points'),mold:$('mold').checked}
  for(const key in finish)data[key]=Number($(key+1).checked)+2*Number($(key+2).checked)
  return data
}
function choices(){
  const {weights,points}=me.choices[size]
  for(const [id,values,caption,unit] of [['weight',weights,'اختر الجراماج',' جم'],['points',points,'بدون','']]){
    const prev=$(id).value
    $(id).replaceChildren(new Option(caption,id==='weight'?'':'0'),...values.map(n=>new Option(n+unit,n)))
    if(values.includes(prev))$(id).value=prev
  }
}
function populate(data){
  size=data.size
  quantitySource=data.sheetCount!==undefined?'sheetCount':'perSheet'
  $('calculator').dataset.sheet=size
  $('sizeText').textContent=sizeLabel(size)
  document.querySelectorAll('[data-size]').forEach(b=>b.classList.toggle('selected',Number(b.dataset.size)===size))
  choices()
  for(const k of ['count','perSheet','sheetCount','weight','points'])$(k).value=data[k]||(k==='points'?'0':'')
  for(const k in finish)for(const i of [1,2])$(k+i).checked=!!(data[k]&i)
  $('mold').checked=!!data.mold
  update()
}
function displaySizes(){
  $('sizes').replaceChildren(...me.sizes.map(next=>{
    const b=document.createElement('button')
    b.type='button'
    b.dir='ltr'
    b.dataset.size=next
    b.textContent=sizeLabel(next)
    b.classList.toggle('selected',size===next)
    b.onclick=()=>{
      if(!me?.choices[next]||size===next)return
      drafts[size]=order()
      populate(drafts[next]||{size:next})
      window.scrollTo(0,0)
    }
    return b
  }))
}
$('clear').onclick=()=>populate({size})
$('order').onsubmit=e=>e.preventDefault()
$('order').onfocusin=e=>{
  if(e.target.classList.contains('derived'))e.target.select()
}
$('order').oninput=e=>{
  const id=e.target.id
  if(id==='perSheet'||id==='sheetCount')quantitySource=id
  if(['count','perSheet','sheetCount'].includes(id))e.target.value=digits(e.target.value)
  update()
}
function connection(ok){
  connected=ok
  $('status').textContent=ok?'الأسعار محدّثة':'انقطع الاتصال'
  $('status').classList.toggle('bad',!ok)
}
function empty(msg){
  result=null
  show('details',false)
  show('actions',false)
  $('quote').textContent=msg
}
function updateQuantities(o){
  const bySheets=quantitySource==='sheetCount'
  const source=$(quantitySource),target=$(bySheets?'perSheet':'sheetCount')
  const inputs=[$('count'),source]
  const invalid=inputs.some(el=>el.value!==''&&(!/^\d+$/.test(el.value)||Number(el.value)<1||Number(el.value)>1e8))
  const valid=!invalid&&inputs.every(el=>el.value!=='')
  const derived=valid?Math.ceil(o.count/o[quantitySource]):0
  source.classList.remove('derived')
  target.classList.toggle('derived',valid)
  target.value=valid?derived:''
  let hint='أدخل أحد العددين ليُحسب الآخر تلقائيًا.'
  if(invalid)hint='أدخل عددًا صحيحًا من 1 إلى 100,000,000.'
  else if(valid){
    const uneven=o.count%o[quantitySource]!==0
    hint=bySheets?'الحبات في الشيت محسوبة تلقائيًا'+(uneven?' بالتقريب للأعلى.':'.')
      :'عدد الشيتات محسوب تلقائيًا'+(uneven?' بالتقريب للأعلى.':'.')
  }
  $('quantityHint').textContent=hint
  return valid
}
function update(){
  clearTimeout(timer)
  const id=++seq,o=order()
  const valid=updateQuantities(o)
  $('sheets').textContent=''
  if(me?.admin&&valid){
    const sheets=num('sheetCount')
    $('sheets').textContent='المطلوب '+fmt(sheets,0)+' شيت  ·  المحتسب '+fmt(Math.ceil(sheets/1000)*1000,0)+' شيت'
  }
  if(!valid||!o.weight)return empty('أدخل الكمية وعدد الشيتات أو الحبات في الشيت، واختر وزن الورق لعرض السعر.')
  empty('جارٍ حساب السعر…')
  timer=setTimeout(()=>quote(id,o),160)
}
const line=(label,value)=>'<div class="row line"><span>'+label+'</span><b>'+value+'</b></div>'
function costLine(label,key,value,r,o){
  const rate=n=>n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:12})
  let formula=''
  if(key==='silver'&&r.rates){
    const faces=o.silver===3?'وجهين':'وجه واحد'
    formula=fmt(r.actual,0)+' شيت × '+rate(r.rates.silver)+' ر.س × '+faces
  }
  if(key==='glue'&&r.rates){
    formula=fmt(o.count,0)+' علبة × '+rate(r.rates.glue)+' ر.س'
    label+=' ('+(o.points===1?'نقطة واحدة':o.points===2?'نقطتان':o.points+(o.points<=10?' نقاط':' نقطة'))+')'
  }
  return line(label+(formula?'<small class="calculation">'+formula+'</small>':''),money(value))
}
async function quote(id,o){
  try{
    const data=await api('quote',{order:o})
    if(id!==seq||!me)return
    connection(true)
    const r=result=data.result
    $('quote').innerHTML='<div class="normal-price">'+line('السعر الطبيعي',money(r.normal))+'</div>'+
      '<div class="minimum-price">'+line('أدنى سعر للبيع',money(r.minimum))+'</div><small>للعلبة الواحدة</small>'
    show('actions')
    show('override',me.admin)
    if(me.admin&&r.costs){
      if(r.manual)$('quote').innerHTML+='<small> · سعران ثابتان لهذا الطلب</small>'
      const labels={paper:'الورق',cutting:'التكسير',printing:'الطباعة',silver:'السولفان',varnish:'الورنيش',glue:'التلزيق',mold:'القالب'}
      $('details').innerHTML='<h3>تفاصيل التكلفة</h3>'+Object.entries(r.costs).filter(([,n])=>n).map(([k,n])=>costLine(labels[k],k,n,r,o)).join('')+line('إجمالي التكلفة',money(r.total))+line('تكلفة العلبة',fmt(r.unit,4)+' ر.س')
      show('details')
    }
    return r
  }catch(e){
    if(id===seq){connection(false);empty(e.message)}
  }
}
async function refresh(force=false){
  if(!me||polling||document.hidden)return
  polling=true
  const before=me
  try{
    const data=await api('me')
    if(me!==before)return
    if(data.name!==me.name||data.release!==me.release)return location.reload()
    const roleChanged=data.admin!==me.admin
    const changed=data.version!==me.version
    me=data
    if(roleChanged){
      closeModal()
      $('details').replaceChildren()
      displayRole()
      if(!me.choices[size]){
        populate(drafts[50]||{size:50})
        connection(true)
        return
      }
    }
    if(changed||roleChanged||force||!connected){
      choices()
      update()
      if(changed)notify('تم تحديث الأسعار')
    }
    connection(true)
  }catch(e){
    if(me===before){
      seq++
      connection(false)
      empty('تعذّر تأكيد السعر. ستتم إعادة المحاولة تلقائيًا.')
    }
  }finally{polling=false}
}
function displayRole(){
  for(const key of Object.keys(drafts))if(!me.choices[key])delete drafts[key]
  displaySizes()
  $('identity').textContent=me.name+(me.admin?' · مدير':'')
  show('management',me.admin)
  show('sheets',me.admin)
}
async function start(){
  try{me=await api('me')}catch(e){signedOut();if(!e.server)$('error').textContent=e.message;return}
  displayRole()
  show('loading',false);show('gate',false);show('workspace')
  connection(true)
  populate({size:50})
}
setInterval(()=>refresh(),3000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(me)update();refresh(true)}})
window.addEventListener('online',()=>refresh(true))
window.addEventListener('offline',()=>{if(me){seq++;connection(false);empty('تعذّر تأكيد السعر دون إنترنت')}})
$('share').onclick=()=>{
  modal('مشاركة السعر','<div class="share-options"><button id="sendNormal" class="normal-price">السعر الطبيعي · '+money(result.normal)+'</button><button id="sendMin" class="minimum-price">أدنى سعر للبيع · '+money(result.minimum)+'</button></div>')
  $('sendNormal').onclick=handle(()=>sendPrice('normal'))
  $('sendMin').onclick=handle(()=>sendPrice('minimum'))
}
async function sendPrice(key){
  const expected=result?.[key]
  closeModal()
  const o=order(),r=await quote(seq,o)
  if(!r)return
  if(r[key]!==expected)return notify('تغيّر السعر. راجع العرض ثم شاركه مجددًا.')
  const sheets=o.sheetCount??Math.ceil(o.count/o.perSheet)
  const capacity=o.perSheet??Math.ceil(o.count/sheets)
  const text=['إبداعات دوما','المقاس \u2066'+sizeLabel(o.size)+'\u2069 سم','الكمية '+fmt(o.count,0)+' علبة','عدد الشيتات '+fmt(sheets,0),'الحبات في الشيت '+fmt(capacity,0),
    'الورق '+o.weight+' جم','نقاط التلزيق '+o.points,...Object.keys(finish).map(k=>finish[k]+' '+sides[o[k]]),
    o.mold?'قالب جديد':'بدون قالب جديد',(key==='normal'?'السعر الطبيعي ':'أدنى سعر للبيع ')+money(r[key])+' للعلبة'].join('\n')
  if(window.DumaShare)window.DumaShare.send(text)
  else if(navigator.share)await navigator.share({text})
  else{await navigator.clipboard.writeText(text);notify('تم نسخ العرض')}
}
const field=(id,label,value='')=>'<label>'+label+'<input id="'+id+'" type="number" min="0" step="any" required inputmode="decimal" value="'+value+'"></label>'
$('override').onclick=()=>{
  const o=order(),version=me.version
  modal('سعر البيع للعلبة','<form id="pair"><p>يُطبَّق السعران على الحسابات المسموح لها باستخدام هذا المقاس عند تطابق المقاس والكمية وكل المواصفات. يبقيان ثابتين حتى تعيد الحساب التلقائي.</p><div class="grid">'+field('normal','السعر الطبيعي',result.normal)+field('min','أدنى سعر للبيع',result.minimum)+'</div><button class="primary">اعتماد السعرين</button><button type="button" id="automatic">العودة للحساب التلقائي</button></form>')
  const save=async pair=>{await api('special',{order:o,pair,version});closeModal();await refresh(true)}
  $('pair').onsubmit=handle(()=>save({minimum:num('min'),normal:num('normal')}))
  $('automatic').onclick=handle(()=>save(null))
}
const group=(title,html)=>'<h3>'+title+'</h3><div class="grid">'+html+'</div>'
function ratesForm(data){
  const {rates,version,defaults,paperDivisors}=data
  let active=size
  function render(){
    const shared=active==='raw'
    const c=shared?{paper:rates.rawPaper}:rates[active]
    function fields(map){return Object.entries(map).map(([k,l])=>field('r_'+k,l,c[k])).join('')}
    function custom(key,label,unit){
      return group(label,Object.entries(c[key]).map(([k,v])=>field(key+k,k+' '+unit,v)).join(''))+
      '<button type="button" class="link" id="add'+key+'">+ إضافة '+unit+'</button>'
    }
    function tier(key,title){
      return group(title,fields({[key+'First']:'أول ألف',[key+'Next']:'كل ألف إضافية',[key+'Fixed']:'رسم مرة بعد الألف الأولى'}))
    }
    const rawTab='<button type="button" id="tabRaw" aria-pressed="'+shared+'">أسعار رزم الورق الخام</button>'
    const tabs='<div class="tabs">'+me.sizes.map(n=>'<button type="button" dir="ltr" id="tab'+n+'" aria-pressed="'+(active===n)+'" class="'+(active===n?'selected':'')+'">'+sizeLabel(n)+'</button>').join('')+'</div>'
    const paper=active===45
      ?custom('paper','سعر الرزمة لكل 100 شيت','جرام')+fields({factor:'معامل سعر الشيت'})
      :'<p class="paper-note">سعر الورق لهذا المقاس = سعر الرزمة الخام <bdi dir="ltr">÷ '+paperDivisors[active]+'</bdi></p>'
    const content=shared
      ?'<p>أدخل سعر الرزمة لكل 100 شيت بالريال مرة واحدة. يقسم التطبيق السعر حسب المقاس.</p>'+
        '<div class="divisors">'+[100,50,33].map(n=>'<div><bdi dir="ltr">'+sizeLabel(n)+'</bdi><strong dir="ltr">÷ '+paperDivisors[n]+'</strong></div>').join('')+'</div>'+
        custom('paper','سعر الرزمة الخام لكل جراماج','جرام')+
        '<p>أسعار <bdi dir="ltr">64 × 45</bdi> مستقلة وتُعدّل من تبويب المقاس.</p>'
      :'<p>كل القيم بالريال. تبقى الأسعار المثبّتة لطلب محدد كما هي عند تغيير الهوامش.</p>'+
        group('الزيادة على التكلفة',fields({normalMargin:'نسبة السعر الطبيعي %',minMargin:'نسبة أدنى سعر %'}))+
        paper+tier('cut','التكسير')+tier('print','الطباعة لكل وجه')+
        group('التشطيب والقالب',fields({silver:'سولفان للشيت الفعلي لكل وجه',varnish:'ورنيش للشيت والوجه',mold:'القالب الجديد'}))+
        custom('glue','التلزيق لكل علبة','نقطة')+
        '<button type="button" id="resetRates">استعادة الافتراضي لهذا المقاس</button>'
    modal('الأسعار الأساسية',rawTab+tabs+'<form id="ratesForm" data-sheet="'+active+'"><div>'+content+'</div><button class="primary price-save">حفظ الأسعار</button></form>')
    function read(){
      if(!$('ratesForm').reportValidity())return false
      for(const k in c){
        if(typeof c[k]==='object')for(const n in c[k])c[k][n]=num(k+n)
        else c[k]=num('r_'+k)
      }
      return true
    }
    function switchTab(next){
      if(next!==active&&read()){active=next;render()}
    }
    $('tabRaw').onclick=()=>switchTab('raw')
    for(const n of me.sizes)$('tab'+n).onclick=()=>switchTab(n)
    for(const key of ['paper','glue'].filter(k=>c[k]))$('add'+key).onclick=()=>{
      if(!read())return
      const value=digits(prompt(key==='paper'?'وزن الورق بالجرام':'عدد نقاط التلزيق')||'')
      if(!value)return
      if(!/^[1-9]\d{0,3}$/.test(value)||value in c[key])return notify('أدخل رقمًا جديدًا بين 1 و9999')
      c[key][value]=''
      render()
      $(key+value).focus()
    }
    if(!shared)$('resetRates').onclick=()=>{rates[active]=JSON.parse(JSON.stringify(defaults[active]));render()}
    $('ratesForm').onsubmit=handle(async()=>{
      if(!read())return
      await api('rates-save',{version,rates})
      closeModal()
      await refresh(true)
    })
  }
  render()
}
$('settings').onclick=handle(async()=>{
  const data=await api('rates')
  if(me?.admin)ratesForm(data)
})
async function users(){
  const {rows}=await api('users')
  if(!me?.admin)return
  modal('إدارة الحسابات','<div id="requests"></div><div id="members"></div>')
  const pending=rows.filter(row=>row.active===-1)
  $('requests').innerHTML='<h3>طلبات التسجيل ('+pending.length+')</h3>'+(pending.length?'':'<p>لا توجد طلبات بانتظار الموافقة.</p>')
  $('members').innerHTML='<h3>الحسابات</h3>'
  for(const row of rows){
    const el=document.createElement('div')
    el.className='row line'
    const state=row.name==='Doma'?'المدير الرئيسي':row.admin?'مدير':({'-1':'بانتظار الموافقة','-2':'طلب مرفوض',0:'محظور',1:'نشط'})[row.active]
    el.innerHTML='<div><bdi>'+escapeText(row.name)+'</bdi><small>'+state+'</small></div>'
    function action(label,style,run){
      const b=document.createElement('button')
      b.textContent=label
      b.className=style
      b.onclick=handle(async()=>{b.disabled=true;try{await run()}finally{b.disabled=false}})
      el.appendChild(b)
    }
    async function change(path){
      await api(path,{name:row.name})
      await users()
    }
    if(row.name===me.name){
      action('كلمة سري','',()=>{
        modal('تغيير كلمة سري','<form id="change"><p>سيتم إنهاء جميع جلسات حساب المدير.</p><label>كلمة السر الجديدة<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password"></label><button class="primary">اعتماد التغيير</button></form>')
        $('change').onsubmit=handle(async e=>{
          await api('password',{name:row.name,password:e.target.elements.password.value})
          signedOut()
        })
      })
    }else if(row.admin){
      if(me.owner)action('سحب الإدارة','danger',async()=>{
        if(confirm('سحب صلاحيات الإدارة من '+row.name+' وإبقاؤه موظفًا؟'))await change('revoke-admin')
      })
    }else if(row.active===-1){
      action('موافقة','approve',()=>change('approve'))
      action('رفض','danger',()=>change('reject'))
    }else if(row.active===1){
      if(me.owner)action('منح الإدارة','approve',async()=>{
        if(confirm('منح '+row.name+' صلاحيات الإدارة؟ سيتمكن من الاطلاع على التكاليف وتعديل الأسعار وإدارة حسابات الموظفين.'))await change('grant-admin')
      })
      action('حظر','danger',async()=>{
        if(confirm('حظر حساب '+row.name+' وإنهاء جلساته؟'))await change('block')
      })
    }else if(row.active===0){
      action('رفع الحظر','approve',()=>change('unblock'))
    }
    $(row.active===-1?'requests':'members').appendChild(el)
  }
}
$('accounts').onclick=handle(users)
start()
