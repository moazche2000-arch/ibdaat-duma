'use strict'
const $=id=>document.getElementById(id)
const show=(id,visible=true)=>$(id).hidden=!visible
const escapeText=s=>String(s).replace(/[&<>"']/g,x=>'&#'+x.charCodeAt(0)+';')
const fmt=(n,d=2)=>n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})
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
$('finishing').innerHTML=Object.entries(finish).map(([key,label])=>
  '<div class="row"><span>'+label+'</span>'+[1,2].map(i=>'<label><input type="checkbox" id="'+key+i+'" aria-label="'+label+' '+sides[i]+'">'+sides[i]+'</label>').join('')+'</div>').join('')
function order(){
  const data={size,count:num('count'),perSheet:num('perSheet'),weight:num('weight'),points:num('points'),mold:$('mold').checked}
  for(const key in finish)data[key]=Number($(key+1).checked)+2*Number($(key+2).checked)
  return data
}
function choices(){
  const {weights,points}=me.choices[size]
  for(const [id,values,caption,unit] of [['weight',weights,'اختر الوزن',' جم'],['points',points,'بدون','']]){
    const prev=$(id).value
    $(id).replaceChildren(new Option(caption,id==='weight'?'':'0'),...values.map(n=>new Option(n+unit,n)))
    if(values.includes(prev))$(id).value=prev
  }
}
function populate(data){
  size=data.size
  document.querySelectorAll('[data-size]').forEach(b=>b.classList.toggle('selected',Number(b.dataset.size)===size))
  choices()
  for(const k of ['count','perSheet','weight','points'])$(k).value=data[k]||(k==='points'?'0':'')
  for(const k in finish)for(const i of [1,2])$(k+i).checked=!!(data[k]&i)
  $('mold').checked=!!data.mold
  update()
}
document.querySelectorAll('[data-size]').forEach(b=>b.onclick=()=>{
  drafts[size]=order()
  const next=Number(b.dataset.size)
  populate(drafts[next]||{size:next})
})
$('clear').onclick=()=>populate({size})
$('order').onsubmit=e=>e.preventDefault()
$('order').oninput=e=>{
  if(['count','perSheet'].includes(e.target.id))e.target.value=digits(e.target.value).replace(/\D/g,'')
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
function update(){
  clearTimeout(timer)
  const id=++seq,o=order()
  const valid=[o.count,o.perSheet].every(x=>Number.isInteger(x)&&x>0&&x<=1e8)
  const sheets=Math.ceil(o.count/o.perSheet)
  $('sheets').textContent=valid?'المطلوب '+fmt(sheets,0)+' شيت  ·  المحتسب '+fmt(Math.ceil(sheets/1000)*1000,0):'كل جزء من الألف يُحتسب ألف شيت كاملة'
  if(!valid||!o.weight)return empty('أدخل الكمية وعدد العلب في الشيت واختر وزن الورق لعرض السعر.')
  empty('جارٍ حساب السعر…')
  timer=setTimeout(()=>quote(id,o),160)
}
const line=(label,value)=>'<div class="row line"><span>'+label+'</span><b>'+value+'</b></div>'
async function quote(id,o){
  try{
    const data=await api('quote',{order:o})
    if(id!==seq||!me)return
    connection(true)
    const r=result=data.result
    $('quote').innerHTML='أدنى سعر للبيع<b>'+money(r.minimum)+'</b><small>للعلبة الواحدة</small>'
    show('actions')
    show('override',me.admin)
    if(me.admin){
      $('quote').innerHTML+=line('السعر الطبيعي',money(r.normal))+(r.manual?'<small>سعران ثابتان لهذا الطلب</small>':'')
      const labels={paper:'الورق',cutting:'التكسير',printing:'الطباعة',silver:'السولفان',varnish:'الورنيش',glue:'التلزيق',mold:'القالب'}
      $('details').innerHTML='<h3>تفاصيل التكلفة</h3>'+Object.entries(r.costs).filter(([,n])=>n).map(([k,n])=>line(labels[k],money(n))).join('')+line('إجمالي التكلفة',money(r.total))+line('تكلفة العلبة',fmt(r.unit,4)+' ر.س')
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
    const changed=data.version!==me.version
    me=data
    if(changed||force||!connected){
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
async function start(){
  try{me=await api('me')}catch(e){signedOut();if(!e.server)$('error').textContent=e.message;return}
  $('identity').textContent=me.name+(me.admin?' · مدير':'')
  for(const id of ['settings','accounts'])show(id,me.admin)
  show('loading',false);show('gate',false);show('workspace')
  connection(true)
  populate({size:50})
}
setInterval(()=>refresh(),3000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(me)update();refresh(true)}})
window.addEventListener('online',()=>refresh(true))
window.addEventListener('offline',()=>{if(me){seq++;connection(false);empty('تعذّر تأكيد السعر دون إنترنت')}})
$('share').onclick=handle(async()=>{
  const o=order(),r=await quote(seq,o)
  if(!r)return
  const text=['إبداعات دوما','المقاس '+o.size+' × 70 سم','الكمية '+fmt(o.count,0)+' علبة','علب في الشيت '+o.perSheet,
    'الورق '+o.weight+' جم','نقاط التلزيق '+o.points,...Object.keys(finish).map(k=>finish[k]+' '+sides[o[k]]),
    o.mold?'قالب جديد':'بدون قالب جديد','أدنى سعر للبيع '+money(r.minimum)+' للعلبة'].join('\n')
  if(window.DumaShare)window.DumaShare.send(text)
  else if(navigator.share)await navigator.share({text})
  else{await navigator.clipboard.writeText(text);notify('تم نسخ العرض')}
})
const field=(id,label,value='')=>'<label>'+label+'<input id="'+id+'" type="number" min="0" step="any" required inputmode="decimal" value="'+value+'"></label>'
$('override').onclick=()=>{
  const o=order(),version=me.version
  modal('سعر البيع للعلبة','<form id="pair"><p>يُطبَّق السعران على جميع الموظفين عند تطابق المقاس والكمية وكل المواصفات. يبقيان ثابتين حتى تعيد الحساب التلقائي.</p><div class="grid">'+field('min','أدنى سعر',result.minimum)+field('normal','السعر الطبيعي',result.normal)+'</div><button class="primary">اعتماد السعرين</button><button type="button" id="automatic">العودة للحساب التلقائي</button></form>')
  const save=async pair=>{await api('special',{order:o,pair,version});closeModal();await refresh(true)}
  $('pair').onsubmit=handle(()=>save({minimum:num('min'),normal:num('normal')}))
  $('automatic').onclick=handle(()=>save(null))
}
const group=(title,html)=>'<h3>'+title+'</h3><div class="grid">'+html+'</div>'
function ratesForm(data){
  const {rates,version,defaults}=data
  let active=size
  function render(){
    const c=rates[active]
    function fields(map){return Object.entries(map).map(([k,l])=>field('r_'+k,l,c[k])).join('')}
    function custom(key,label,unit){
      return group(label,Object.entries(c[key]).map(([k,v])=>field(key+k,k+' '+unit,v)).join(''))+
      '<button type="button" class="link" id="add'+key+'">+ إضافة '+unit+'</button>'
    }
    function tier(key,title){
      return group(title,fields({[key+'First']:'أول ألف',[key+'Next']:'كل ألف إضافية',[key+'Fixed']:'رسم مرة بعد الألف الأولى'}))
    }
    const html='<div class="tabs">'+[50,100].map(n=>'<button dir="ltr" id="tab'+n+'" class="'+(active===n?'selected':'')+'">70 × '+n+'</button>').join('')+'</div><form id="ratesForm"><p>كل القيم بالريال. الأسعار الثابتة لطلب محدد تبقى كما هي عند تغيير الهوامش.</p><div>'+
    group('الزيادة على التكلفة',fields({minMargin:'هامش الأدنى %',normalMargin:'هامش الطبيعي %'}))+
    custom('paper','سعر الرزمة لكل 100 شيت','جرام')+fields({factor:'معامل سعر الشيت'})+
    tier('cut','التكسير')+tier('print','الطباعة لكل وجه')+
    group('التشطيب والقالب',fields({silver:'سولفان للشيت والوجه',varnish:'ورنيش للشيت والوجه',mold:'القالب الجديد'}))+
    custom('glue','التلزيق لكل علبة','نقطة')+'</div><button type="button" id="resetRates">استعادة الافتراضي لهذا المقاس</button><button class="primary price-save">حفظ الأسعار للمقاسين</button></form>'
    modal('الأسعار الأساسية',html)
    function read(){
      if(!$('ratesForm').reportValidity())return false
      for(const k in c){
        if(typeof c[k]==='object')for(const n in c[k])c[k][n]=num(k+n)
        else c[k]=num('r_'+k)
      }
      return true
    }
    for(const n of [50,100])$('tab'+n).onclick=()=>{if(read()){active=n;render()}}
    for(const key of ['paper','glue'])$('add'+key).onclick=()=>{
      if(!read())return
      const value=digits(prompt(key==='paper'?'وزن الورق بالجرام':'عدد نقاط التلزيق')||'')
      if(!value)return
      if(!/^[1-9]\d{0,3}$/.test(value)||value in c[key])return notify('أدخل رقمًا جديدًا بين 1 و9999')
      c[key][value]=''
      render()
      $(key+value).focus()
    }
    $('resetRates').onclick=()=>{rates[active]=JSON.parse(JSON.stringify(defaults[active]));render()}
    $('ratesForm').onsubmit=handle(async()=>{
      if(!read())return
      await api('rates-save',{version,rates})
      closeModal()
      await refresh(true)
    })
  }
  render()
}
$('settings').onclick=handle(async()=>ratesForm(await api('rates')))
async function users(){
  const {rows}=await api('users')
  modal('إدارة الحسابات','<form id="userForm"><label>اسم موظف جديد<input name="name" required minlength="2" maxlength="40" autocomplete="off"></label><label>كلمة السر<input name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label><button class="primary">إضافة موظف</button></form><div class="list"></div>')
  $('userForm').onsubmit=handle(async e=>{await api('create',Object.fromEntries(new FormData(e.target)));await users()})
  for(const row of rows){
    const el=document.createElement('div')
    el.className='row line'
    el.innerHTML='<div>'+escapeText(row.name)+'<small>'+(row.name==='Doma'?'مدير':row.active===-1?'بانتظار الموافقة':row.active?'نشط':'معطّل')+'</small></div><button>كلمة السر</button>'
    el.querySelector('button').onclick=()=>{
      modal('تغيير كلمة السر','<form id="change"><p>سيتم إنهاء الجلسات المحفوظة لحساب '+escapeText(row.name)+'</p><label>كلمة السر الجديدة<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password"></label><button class="primary">اعتماد التغيير</button></form>')
      $('change').onsubmit=handle(async e=>{
        await api('password',{name:row.name,password:e.target.elements.password.value})
        if(row.name==='Doma')signedOut()
        else await users()
      })
    }
    if(row.active===-1){
      el.querySelector('button').remove()
      for(const [path,label] of [['approve','موافقة'],['reject','رفض']]){
        const b=document.createElement('button')
        b.textContent=label
        b.className=path==='approve'?'link':'danger'
        b.onclick=handle(async()=>{await api(path,{name:row.name});await users()})
        el.appendChild(b)
      }
    }else if(row.name!=='Doma'){
      const b=document.createElement('button')
      b.textContent=row.active?'تعطيل':'تفعيل'
      b.onclick=handle(async()=>{await api('toggle',{name:row.name});await users()})
      el.appendChild(b)
    }
    $('panel').querySelector('.list').appendChild(el)
  }
}
$('accounts').onclick=handle(users)
async function edit(kind,record={}){
  const project=kind==='project',o=record.order||order()
  const customers=project?(await api('records',{kind:'customer'})).rows:[]
  modal(project?'حفظ مشروع':'بيانات العميل','<form id="editor"><label>'+(project?'اسم المشروع':'اسم العميل')+'<input required maxlength="100" id="title"></label><label>'+(project?'العميل أو ملاحظة':'الهاتف أو ملاحظة')+'<input id="note" list="people" maxlength="500"></label><datalist id="people">'+customers.map(r=>'<option value="'+escapeText(r.title)+'"></option>').join('')+'</datalist>'+(project?'<p>تُحفظ المواصفات ويُعاد التسعير عند فتح المشروع.</p>':'')+'<button class="primary">حفظ</button></form>')
  $('title').value=record.title||''
  $('note').value=record.note||''
  $('editor').onsubmit=handle(async()=>{
    await api('save',{kind,id:record.id,title:$('title').value,note:$('note').value,order:o})
    closeModal()
    notify('تم الحفظ')
  })
}
async function records(kind){
  const {rows}=await api('records',{kind})
  const project=kind==='project'
  modal(project?'المشاريع':'العملاء',(project?'':'<button class="primary" id="add">إضافة عميل</button>')+(rows.length?'':'<p>لا توجد سجلات محفوظة بعد.</p>'))
  if(!project)$('add').onclick=handle(()=>edit(kind))
  for(const row of rows){
    const el=document.createElement('div')
    el.className='row line'
    el.innerHTML='<div>'+escapeText(row.title)+'<small>'+escapeText(row.note)+'</small></div><button>'+(project?'فتح':'تعديل')+'</button><button class="danger">حذف</button>'
    el.children[1].onclick=handle(async()=>{
      if(!project)return edit(kind,row)
      closeModal()
      populate(row.order)
      window.scrollTo(0,0)
    })
    el.children[2].onclick=handle(async()=>{
      if(confirm('حذف '+row.title+'؟')){await api('remove',{kind,id:row.id});await records(kind)}
    })
    $('panel').appendChild(el)
  }
}
$('projects').onclick=handle(()=>records('project'))
$('customers').onclick=handle(()=>records('customer'))
$('save').onclick=handle(()=>edit('project'))
start()
