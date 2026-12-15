import {csv,preview,key} from './generator.js'
const $ = id => document.getElementById(id)
const pretty = data => JSON.stringify(data,null,2)
const read = id => JSON.parse($(id).value)
function project(){
  const data = {models:read('models'),instances:read('instances')}
  validate(data)
  return data
}
let devices = [], result
function invalidate(){
  result = null
  $('download').disabled = true
  $('status').textContent = '请重新预览'
}
function selected(){
  const m = read('models').find(m=>key(m)===$('choice').value)
  if (!m) throw Error('请选择模型版本')
  return m
}
function profiles(){
  const list = $('choice').value ? ['Full',...Object.keys(selected().profiles ?? {})] : []
  $('profile').replaceChildren(...list.map(k=>new Option(k,k)))
}
function refresh(){
  $('choice').replaceChildren(...read('models').map(m=>new Option(key(m),key(m))))
  profiles()
}
function validate(p){
  if (!Array.isArray(p.models) || !Array.isArray(p.instances)) throw Error('工程格式错误')
  preview({models:p.models,instances:[]},[])
}
function load(p){
  validate(p)
  $('models').value = pretty(p.models)
  $('instances').value = pretty(p.instances)
  refresh()
}
function output(file,value){
  const a = document.createElement('a')
  a.download = file+'.json'
  a.href = URL.createObjectURL(new Blob([pretty(value)],{type:'application/json'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function on(id,fn,event='click'){
  $(id).addEventListener(event,async()=>{
    try {
      if (id !== 'download') invalidate()
      if ($(id).type !== 'file') return fn()
      const file = $(id).files[0]
      $(id).value = ''
      const text = await file.text()
      invalidate()
      fn(id==='batch'?text:JSON.parse(text))
    } catch(e){ invalidate(); $('status').textContent = e.message }
  })
}
for (const field of ['models','instances']) $(field).oninput = invalidate
on('models',refresh,'change')
on('save',()=>{
  const data = project()
  localStorage.setItem('engineering',pretty(data))
  $('status').textContent = '已保存模型与实例'
})
on('open',load,'change')
on('backup',()=>output('engineering',project()))
on('model',m=>load({...project(),models:[...read('models'),m]}),'change')
on('exportModel',()=>output('model',selected()))
on('choice',profiles,'change')
on('mode',()=>$('indices').disabled=$('mode').value==='scalar','change')
on('fork',()=>{
  const m = {...selected(),version:$('version').value}
  load({models:[...read('models'),m],instances:read('instances')})
  $('choice').value=key(m)
  profiles()
})
on('source',data=>{
  devices = []
  $('device').replaceChildren()
  if (!Array.isArray(data)) throw Error('需要 FUXA 设备数组')
  devices = data
  $('device').replaceChildren(...data.filter(d=>d.type==='ADSclient').map(d=>new Option(d.name+' · '+d.id,d.id)))
},'change')
on('add',()=>{
  const list = read('instances')
  const array = {mode:$('mode').value}
  const parts = $('indices').value.split(',')
  if (array.mode !== 'scalar') {
    if (parts.length>2 || parts.some(v=>!/^-?\d+(:-?\d+){0,2}$/.test(v))) throw Error('请输入一维或二维索引、范围')
    if (array.mode==='element') array.indices=parts.map(Number)
    else array.dimensions=parts.map(v=>{
      const [start,end,step=1]=v.split(':').map(Number)
      return {start,end,step}
    })
  }
  const instance = {deviceId:$('device').value,model:key(selected()),profile:$('profile').value,
    tagPrefix:$('prefix').value,adsSymbol:$('symbol').value,array,memberOverrides:{}}
  if ($('naming').value) instance.namingTemplate=$('naming').value
  list.push(instance)
  preview({models:read('models'),instances:list},devices)
  $('instances').value = pretty(list)
})
on('batch',text=>$('instances').value=pretty([...read('instances'),...csv(text)]),'change')
on('run',()=>{
  result = preview(project(),devices)
  const targets = new Set(project().instances.map(c=>c.deviceId))
  const connections = devices.filter(d=>targets.has(d.id)).map(d=>({
    id:d.id,name:d.name,enabled:d.enabled,address:d.property.address,router:d.property.router,port:d.property.port
  }))
  $('status').textContent = result.rows.length+' Tags\n'+pretty(connections)+'\n'+pretty(result.rows)
  $('download').disabled = !result.rows.length
})
on('download',()=>{
  if (result && confirm('已复核设备连接参数、启用状态和预览结果？仅下载文件。')) output('devices-preview',result.devices)
})
load(JSON.parse(localStorage.getItem('engineering')) ?? {models:[await (await fetch('/valve.v1.json')).json()],instances:[]})
