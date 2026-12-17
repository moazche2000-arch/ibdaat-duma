export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname
    const settings={DB:env.DB,ADMIN_HASH:env.ADMIN_HASH,RELEASE:release}
    if(path.startsWith('/api/'))return api(request,settings)
    const file={'/client/':'index.html','/client/style.css':'style.css','/client/app.js':'app.js'}[path]
    if(!file)return new Response('Not found',{status:404})
    const verify=new Request(new URL('/api/me',request.url),{method:'POST',headers:{
      'Cookie':request.headers.get('Cookie')||'','Content-Type':'application/json'},body:'{}'})
    const auth=await api(verify,settings)
    if(!auth.ok)return new Response('Unauthorized',{status:401})
    const mime={'index.html':'text/html','style.css':'text/css','app.js':'text/javascript'}
    return new Response(files[file],{headers:{
      'Content-Type':mime[file]+'; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'
    }})
  }
}
