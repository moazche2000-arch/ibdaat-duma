import {readFileSync as read,writeFileSync as write,mkdirSync,cpSync,existsSync} from 'node:fs'
const src=file=>read(file,'utf8')
const files=Object.fromEntries(['index.html','style.css','app.js'].map(name=>[name,src('web/'+name)]))
files['index.html']=files['index.html'].replaceAll('<!-- company-logo -->',src('web/brand.svg').trim())
mkdirSync('dist/server',{recursive:true})
const code=src('pricing.mjs')+'\n'+src('api.mjs').replace(/^import .*\n/,'')+'\nconst release='+Date.now()+'\nconst files='+JSON.stringify(files)+'\n'+src('worker.mjs')
write('dist/server/index.js',code.replace(/^export (?!default )/gm,''))
cpSync('drizzle','dist/server/drizzle',{recursive:true})
if(existsSync('.openai/hosting.json'))cpSync('.openai/hosting.json','dist/server/hosting.json')
// The account screen is packaged only in the Android app.
const gate=files['index.html'].split('<div id="workspace"')[0]
  .replace('/client/style.css','/mobile.css').replace('/client/app.js','/mobile.js')
  .replace('<h2>','<h2 id="title">').replace('<button class="primary">','<button id="submit" class="primary">')
  .replace('<small>','<button id="switch" type="button" class="link">إنشاء حساب جديد</button><small id="hint">')
mkdirSync('build/assets',{recursive:true})
write('build/assets/mobile.html',gate+'</body></html>')
write('build/assets/mobile.js',src('web/login.js'))
write('build/assets/mobile.css',files['style.css'])
