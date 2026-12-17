const $=id=>document.getElementById(id)
let registering=false
const form=$('login')
function switchMode(value){
  registering=value
  $('title').textContent=value?'طلب حساب موظف':'تسجيل الدخول'
  $('submit').textContent=value?'إرسال طلب التسجيل':'دخول'
  $('switch').textContent=value?'العودة لتسجيل الدخول':'إنشاء حساب جديد'
  $('hint').textContent=value?'يحتاج الحساب إلى موافقة المدير قبل استخدام الحاسبة.':'سيبقى حسابك مسجّلًا على هذا الجهاز حتى تسجّل الخروج.'
  $('error').textContent=''
  form.elements.password.autocomplete=value?'new-password':'current-password'
  form.elements.password.minLength=value?8:1
}
$('switch').onclick=()=>switchMode(!registering)
$('reveal').onclick=()=>{
  const input=form.elements.password
  const hide=input.type==='text'
  input.type=hide?'password':'text'
  $('reveal').textContent=hide?'إظهار':'إخفاء'
}
async function request(path,body={}){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000)
  try{
    const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:ctrl.signal})
    const data=await res.json()
    if(res.ok)return true
    if(path!=='me'||res.status!==401)$('error').textContent=data.error
  }catch(e){$('error').textContent='تعذّر الاتصال. تحقق من الإنترنت وأعد المحاولة.'}
  finally{clearTimeout(timer)}
  return false
}
function enter(){
  if(window.DumaShare)window.DumaShare.persist()
  location.replace('/client/')
}
form.onsubmit=async event=>{
  event.preventDefault()
  $('error').textContent=''
  $('submit').disabled=$('switch').disabled=true
  if(await request(registering?'register':'login',Object.fromEntries(new FormData(form)))){
    if(!registering)return enter()
    switchMode(false)
    form.elements.password.value=''
    $('error').textContent='تم إرسال طلبك. سجّل الدخول بعد موافقة المدير.'
  }
  $('submit').disabled=$('switch').disabled=false
}
switchMode(false)
async function checkSession(){
  if(await request('me'))return enter()
  $('loading').hidden=true
  $('gate').hidden=false
}
checkSession()
window.addEventListener('online',checkSession)
