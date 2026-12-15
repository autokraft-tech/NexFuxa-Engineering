const primitive = new Map(Object.entries({BOOL:'boolean', STRING:'string', INT:'number',
  UINT:'number', DINT:'number', UDINT:'number', REAL:'number', LREAL:'number'}))
const ident = /^[a-z_]\w*$/i
function check(ok, detail) {
  if (!ok) throw Error('检查失败 · ' + detail)
}
export const key = m => m.name + '@' + m.version

function properties(p = {}) {
  check(p && Object.keys(p).every(k => ['description','daq','format','scale','unsPath','scaleReadFunction','scaleWriteFunction'].includes(k)), 'Tag 属性')
  for (const k of ['description','unsPath','scaleWriteFunction','scaleReadFunction'])
    check(p[k] == null || typeof p[k] === 'string', k)
  const d = p.daq ?? {}
  check(!d.restored && Object.keys(d).every(k => k === 'interval' ? Number.isSafeInteger(d[k]) && d[k] > 0 :
    ['enabled','changed','restored'].includes(k) && typeof d[k] === 'boolean'), 'DAQ / Restore')
  check(p.format == null || Number.isInteger(p.format) && p.format >= 0 && p.format <= 100, 'format')
  return p
}

export function members(m) {
  check(typeof m.name === 'string' && ident.test(m.name) && /^\d+\.\d+\.\d+$/.test(m.version), key(m))
  const result = new Map(), stack = new Set()
  function walk(type, path) {
    if (primitive.has(type) && path) {
      check(result.size < 500, '成员上限 500')
      result.set(path, primitive.get(type))
      return
    }
    check(Object.hasOwn(m.types,type) && !stack.has(type) && stack.size < 32, type)
    stack.add(type)
    const entries = Object.entries(m.types[type])
    check(entries.length, type)
    for (const [name, child] of entries) {
      check(ident.test(name) && typeof child === 'string', name)
      walk(child, path ? path + '.' + name : name)
    }
    stack.delete(type)
  }
  walk(m.rootType, '')
  for (const [name, paths] of Object.entries(m.profiles ?? {}))
    check(name !== 'Full' && Array.isArray(paths) && paths.length && new Set(paths).size === paths.length && paths.every(p => result.has(p)), name)
  for (const [path,p] of Object.entries(m.memberDefaults ?? {})) check(result.has(path) && properties(p), path)
  return result
}

function points(a) {
  if (a.mode === 'scalar') return [[]]
  const valid = n => Number.isSafeInteger(n) && n >= -2147483648 && n <= 2147483647
  if (a.mode === 'element') {
    check([1,2].includes(a.indices.length) && a.indices.every(valid), '单元素索引')
    return [a.indices]
  }
  check(a.mode === 'range' && [1,2].includes(a.dimensions.length), '维度')
  let grid = [[]]
  for (const {start,end,step=1} of a.dimensions) {
    check(valid(start) && valid(end) && valid(step) && step !== 0 && (end-start)*step >= 0, '范围')
    const count = Math.floor((end-start)/step)+1
    check(count * grid.length <= 500, '范围过大')
    grid = grid.flatMap(row => Array.from({length:count}, (_,i) => [...row,start+i*step]))
  }
  return grid
}

export function preview({models, instances}, source) {
  const devices = structuredClone(source), rows = [], catalog = new Map(), ids = new Set(), used = new Set()
  check(Array.isArray(devices) && new Set(devices.map(d => d.id)).size === devices.length, '设备 ID')
  for (const d of devices) {
    check(d.id && d.tags && !Array.isArray(d.tags), d.id)
    for (const [id,t] of Object.entries(d.tags)) {
      check(id === t.id && !ids.has(id) && !t.daq?.restored && !t.restore, 'ID / Restore ' + id)
      ids.add(id)
    }
  }
  for (const m of models) {
    check(!catalog.has(key(m)), key(m))
    catalog.set(key(m), {model:m, paths:members(m)})
  }
  for (const c of instances) {
    const device = devices.find(d => d.id === c.deviceId)
    check(device?.type === 'ADSclient' && device.property && typeof device.enabled === 'boolean', c.deviceId)
    check(c.adsSymbol.split('.').every(s => ident.test(s)) && c.tagPrefix && ident.test(c.tagPrefix), c.adsSymbol)
    check(!c.valueKind || ['primitive','structure'].includes(c.valueKind), c.valueKind)
    const entry = c.valueKind === 'primitive' ? {paths:new Map([['$value',primitive.get(c.plcType)]])} : catalog.get(c.model)
    check(entry && (entry.model || primitive.has(c.plcType)), c.model || c.plcType)
    const {model,paths} = entry
    let selected = !c.profile || c.profile === 'Full' ? [...paths.keys()] : model?.profiles?.[c.profile]
    check(Array.isArray(selected), c.profile)
    if (c.memberPaths !== undefined) {
      const list = c.memberPaths
      check(Array.isArray(list) && new Set(list).size === list.length && list.every(p=>paths.has(p)), 'memberPaths')
      selected = selected.filter(p=>list.includes(p))
      check(selected.length, 'Profile 中没有选中的成员')
    }
    for (const [p,v] of Object.entries(c.memberOverrides ?? {})) check(paths.has(p) && properties(v), p)
    for (const point of points(c.array)) for (const p of selected) {
      const suffix = p === '$value' ? '' : '.' + p
      const address = c.adsSymbol + (point.length ? '[' + point + ']' : '') + suffix
      const member = suffix.slice(1).replaceAll('.','_').replace(/([A-Z])([A-Z][a-z])/g,'$1_$2').replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase()
      const fields = {prefix:c.tagPrefix,index:point.join('_'),member}
      const name = c.namingTemplate ? c.namingTemplate.replace(/\{(prefix|index|member)\}/g, (_,k)=>fields[k]) :
        Object.values(fields).filter(Boolean).join('_')
      check(ident.test(name) && name.length <= 128 && rows.length < 500, name)
      const type = paths.get(p), tags = Object.values(device.tags)
      const matches = tags.filter(t => t.address?.toLowerCase() === address.toLowerCase())
      const old = matches[0]
      for (const field of [name,address]) {
        const ref = JSON.stringify([device.id,field.toLowerCase()])
        check(!used.has(ref), field)
        used.add(ref)
      }
      check(matches.length <= 1 && (!old || old.address === address && old.type.toLowerCase() === type) &&
        !tags.some(t => t !== old && t.name.toLowerCase() === name.toLowerCase()), '冲突 ' + address)
      const base = model?.memberDefaults?.[p], override = c.memberOverrides?.[p]
      const id = old?.id ?? 't_' + crypto.randomUUID()
      const daq = {enabled:false,changed:false,interval:60,...base?.daq,...override?.daq,restored:false}
      if (!old) device.tags[id] = {id,name,address,type,...base,...override,daq}
      rows.push({device:device.name,enabled:device.enabled,action:old?'保留':'新增',...device.tags[id]})
    }
  }
  return {rows,devices}
}

export function legacyRow(row) {
  const index = row['Array Indices']
  check(!index || /^\d+(,\d+)?$/.test(index), index)
  const model = row['Device Model']
  return {tagPrefix:row['Device Name'],deviceId:row['PLC Device ID'],model:model.includes('@')?model:model+'@1.0.0',
    adsSymbol:row['Array Symbol'],profile:row.Profile, namingTemplate:'{prefix}_{member}',
    array:index ? {mode:'element',indices:index.split(',').map(Number)} : {mode:'scalar'}}
}
export function csv(text) {
  const [header,...lines] = text.trim().split(/\r?\n/)
  check(header === 'Device Name,PLC Device ID,Device Model,Array Symbol,Array Indices,Profile','CSV 表头')
  return lines.map(line => {
    const parts = line.match(/^([^,]*),([^,]*),([^,]*),([^,]*),("[\d,]+"|\d*),([^,]*)$/)
    check(parts,line)
    return legacyRow(Object.fromEntries(header.split(',').map((k,i)=>[k,parts[i+1].replaceAll('"','')])))
  })
}
