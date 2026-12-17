import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {runInNewContext} from 'node:vm'
import {stripTypeScriptTypes} from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readProfile,bindingCheck} from '../packages/fuxa-adapter/index.ts'
import {preview,csv} from '../packages/engineering-core/index.ts'
import type {Device} from '../packages/contracts/index.ts'
import {device} from '../packages/contracts/index.ts'
const source=device.array().parse(sample)
import valve from '../valve.v1.json' with {type:'json'}
import sample from '../devices.sanitized.json' with {type:'json'}
const root=resolve(process.env.FUXA_ROOT??'../FUXA')
const read=(file:string)=>readFileSync(resolve(root,file),'utf8')
const {bind}=await import(pathToFileURL(root+'/client/src/app/nexfuxa/binding.ts').href)
const method=read('client/src/app/_services/project.service.ts').match(/    importDevices\(devices: Device\[\]\) \{[\s\S]*?\n    \}/)![0]
const service=runInNewContext(stripTypeScriptTypes('({'+method+'})'))
const instances=csv(readFileSync('valves.csv','utf8'))
for(const svg of ['NexPlc_Valve','NexFuxa_ValveSymbol'])for(const clean of [false,true]){
 test(svg+(clean?' fresh':' preserved'),()=>{
 const binding=readProfile(read('custom/widgets/valves/'+svg+'.svg'))
 const input:Device[]=structuredClone(source)
 if(clean)input[1].tags={}
 const result=preview({models:[valve],instances},input)
 const imported:Device[]=[]
 service.importDevices.call({getDevices:()=>({}),setDevice:(d:Device)=>imported.push(d),notifyError:assert.fail},JSON.parse(JSON.stringify(result.devices)))
 assert.deepEqual(imported,result.devices)
 for(const check of bindingCheck({name:'test',devices:input,instances,binding},result)){
 const widget={bindingProfile:binding,varsToBind:Object.keys(binding.bindings).map(originalName=>({originalName,type:'boolean'})),prefixBinding:{deviceId:check.device,parameters:{'#1':check.prefix}}}
 const rows=bind(widget,imported)
 assert.equal(rows.length,6)
 assert.equal(rows.filter((r:{tagId:string})=>r.tagId).length,clean||check.prefix==='V102'?6:2)
 assert.equal(check.rows.filter(r=>!r.error).length,clean||check.prefix==='V102'?6:2)
 assert.ok(check.mapping)
 assert.deepEqual(bind({...widget,bindingProfile:check.mapping},imported).map((r:{tagId:string})=>r.tagId),check.rows.map(r=>r.id))
 }
 })
}

