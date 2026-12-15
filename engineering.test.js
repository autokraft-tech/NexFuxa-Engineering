import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {csv,preview,members} from './generator.js'
const json = path => JSON.parse(readFileSync(path))
const models = [json('valve.v1.json')]
const devices = json('devices.sanitized.json')
const instances = csv(readFileSync('valves.csv','utf8'))
const run = c => preview({models,instances:[{...instances[0],...c}]},devices)
test('旧设备保留原有属性和 ID，重复生成无变化',()=>{
  const first = preview({models,instances},devices)
  assert.equal(first.rows.length,40)
  assert.equal(first.rows.filter(t=>t.action==='保留').length,8)
  for (const [id,t] of Object.entries(devices[1].tags)) assert.deepEqual(first.devices[1].tags[id],t)
  assert.deepEqual(preview({models,instances},first.devices).devices,first.devices)
})
test('二维范围、属性优先级、标量和单元素',()=>{
  const c = {valueKind:'primitive',plcType:'REAL',adsSymbol:'GVL.test',namingTemplate:'',tagPrefix:'A'}
  const dim = {start:1,end:2}
  assert.equal(run({...c,array:{mode:'range',dimensions:[dim,dim]}}).rows[3].name,'A_2_2')
  assert.equal(run({...c,array:{mode:'element',indices:[5]}}).rows[0].address,'GVL.test[5]')
  assert.equal(run({...c,array:{mode:'scalar'}}).rows[0].address,'GVL.test')
  const field = 'Cmd.Extend'
  const model = {...models[0],memberDefaults:{[field]:{format:2,description:'abc'}}}
  const row = preview({models:[model],instances:[{...instances[1],memberOverrides:{[field]:{format:1}}}]},devices).rows[0]
  assert.equal(row.format,1)
  assert.equal(row.description,'abc')
  assert.equal(row.daq.restored,false)
})
test('拒绝循环、冲突、Restore 和超限',()=>{
  assert.throws(()=>members({...models[0],rootType:'A',types:{A:{a:'A'}}}))
  assert.throws(()=>preview({models,instances:[instances[0],instances[0]]},devices))
  assert.throws(()=>run({memberOverrides:{'Cmd.Extend':{daq:{restored:true}}}}))
  assert.throws(()=>run({array:{mode:'range',dimensions:[{start:0,end:99999}]}}))
  const copy = structuredClone(devices)
  Object.values(copy[1].tags)[0].daq.restored=true
  assert.throws(()=>preview({models,instances},copy))
})
test('旧项目 SQLite 只读迁移',()=>{
  const path = join(mkdtempSync(join(tmpdir(),'nfx-')),'sample.db')
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE general(name TEXT PRIMARY KEY,value TEXT)')
  db.prepare('INSERT INTO general VALUES (?,?)').run('plcTagGeneratorConfigurations',JSON.stringify(instances))
  db.close()
  const before = readFileSync(path)
  execFileSync(process.execPath,['migrate.js',path,path+'.json'])
  assert.deepEqual(json(path+'.json'),{models,instances})
  assert.deepEqual(readFileSync(path),before)
})
test('旧配置的成员子集和反向范围不会扩展出额外命令',()=>{
  const result = run({memberPaths:['Sts.Error'],array:{mode:'range',dimensions:[{start:2,end:1,step:-1}]},namingTemplate:'{prefix}_{index}_{member}'})
  assert.deepEqual(result.rows.map(t=>t.address), ['GVL.g_aValve_HMI[2].Sts.Error','GVL.g_aValve_HMI[1].Sts.Error'])
  assert.throws(()=>run({profile:'Status',memberPaths:['Cmd.Extend']}))
})
