// Example values for public development only. Production prices are private.
const base = {
  paper:{250:10,300:15,350:20,400:25},
  glue:{1:0.01,2:0.02,3:0.03,4:0.04,6:0.06,8:0.08},
  factor:0.5, cutFirst:100,cutNext:25,cutFixed:0,
  printFirst:100, printNext:25,printFixed:0,
  silver:0.01,varnish:0.01,mold:100,minMargin:10,normalMargin:20
}
export const defaults = {50:base,45:smallSheetRates(base),100:{...base,factor:1,cutFirst:200,printFirst:200,printFixed:10}}
export function check(test,message='تحقق من القيم المدخلة',status=400){
  if(!test)throw Object.assign(new Error(message),{status})
}
export const sheetSizes=[50,45,100]
export function smallSheetRates(source){
  return {...source,paper:{...source.paper},glue:{...source.glue},factor:0.5}
}
const validMoney = value=>Number.isFinite(value)&&value>=0&&value<=1e6
export function validateConfig(config){
  const clean={}
  for(const size of sheetSizes){
    const c=config?.[size], d=clean[size]={}
    for(const key of Object.keys(base)){
      if(key==='paper'||key==='glue'){
        d[key]={}
        const keys=Object.keys(c?.[key]||{})
        check(keys.length<=80)
        for(const k of [...new Set([...Object.keys(base[key]),...keys])]){
          check(/^[1-9]\d{0,3}$/.test(k)&&validMoney(c?.[key]?.[k]))
          d[key][k]=c[key][k]
        }
      }else{
        check(validMoney(c?.[key]))
        d[key]=c[key]
      }
    }
    check(d.factor>0,'معامل الورق يجب أن يكون أكبر من صفر')
    check(d.minMargin<=d.normalMargin,'هامش السعر الطبيعي أقل من هامش الحد الأدنى')
  }
  return clean
}
export function normalize(input,config){
  const {size,count,sheetCount,weight,points}=input||{}
  const bySheets=sheetCount!==undefined
  check(bySheets!==(input?.perSheet!==undefined),'أدخل عدد الشيتات أو عدد الحبات في الشيت')
  const quantity=bySheets?sheetCount:input.perSheet
  check(sheetSizes.includes(size)&&[count,quantity].every(n=>Number.isInteger(n)&&n>0&&n<=1e8))
  const perSheet=bySheets?Math.ceil(count/sheetCount):quantity
  const c=config[size]
  check(Number.isInteger(weight)&&Object.hasOwn(c.paper,weight))
  check(Number.isInteger(points)&&(points===0||Object.hasOwn(c.glue,points)))
  const order={size,count,perSheet,weight,points}
  for(const k of ['printing','silver','varnish']){
    check([0,1,2,3].includes(input[k]))
    order[k]=input[k] // 1 inner, 2 outer, 3 both
  }
  check(typeof input.mold==='boolean')
  order.mold=input.mold
  // Keep existing fixed-price keys for equivalent orders. Rounding the
  // capacity back to sheets must never reduce an explicit sheet count.
  if(bySheets&&sheetCount!==Math.ceil(count/perSheet))order.sheetCount=sheetCount
  return order
}
export function calculate(order,config,override=null){
  const {size,count,perSheet,weight,points,printing,silver,varnish,mold}=order
  const c=config[size]
  const actual=order.sheetCount??Math.ceil(count/perSheet)
  const lots=Math.ceil(actual/1000), billed=lots*1000
  const tier=key=>c[key+'First']+(lots-1)*c[key+'Next']+(lots>1?c[key+'Fixed']:0)
  const sides=value=>(value&1)+(value>>1)
  const rates={silver:c.silver,glue:points?c.glue[points]:0}
  // Lamination is charged per actual sheet face. Glue is priced per box
  // using the total rate for the selected point count.
  const costs={
    paper:c.paper[weight]*c.factor*actual/100,
    cutting:tier('cut'),printing:tier('print')*sides(printing),
    silver:rates.silver*actual*sides(silver),varnish:c.varnish*billed*sides(varnish),
    glue:rates.glue*count,mold:mold?c.mold:0
  }
  const total=Object.values(costs).reduce((a,b)=>a+b,0)
  const unit=total/count
  const sell=margin=>Math.ceil(Number((unit*(100+margin)).toPrecision(14)))/100
  const minimum=override?.minimum??sell(c.minMargin)
  const normal=override?.normal??sell(c.normalMargin)
  return {actual,billed,rates,costs,total,unit,minimum,normal,manual:!!override}
}
export function fixedPrices(pair){
  check(validMoney(pair?.minimum)&&validMoney(pair?.normal)&&pair.minimum>0&&pair.normal>=pair.minimum,
    'أدخل سعرين موجبين، على أن يكون الطبيعي مساويًا للأدنى أو أعلى منه')
  return {minimum:pair.minimum,normal:pair.normal}
}
