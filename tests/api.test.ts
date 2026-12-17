import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {build} from '../server/app.ts'
import {csv} from '../packages/engineering-core/index.ts'
import devices from '../devices.sanitized.json' with {type:'json'}
import valve from '../valve.v1.json' with {type:'json'}
test('migration, revision, immutable models, isolated exports and restart',async()=>{
 const file=join(mkdtempSync(join(tmpdir(),'eng-')),'test.db')
 let app=await build(file)
 const post=async(url:string,payload?:object,status=200)=>{
 const r=await app.inject({url,method:'POST',payload})
 assert.equal(r.statusCode,status,r.body.slice(0,300));return r.json()
 }
 const instances=csv(readFileSync('valves.csv','utf8'))
 const p={name:'one',devices,instances}
 const base='/api/projects'
 const a=base+'/'+(await post(base,p)).id,b=base+'/'+(await post(base,p)).id
 const first=await post(a+'/1/preview')
 assert.equal(first.rows.length,40)
 assert.equal(first.rows.filter((r:{action:string})=>r.action==='保留').length,8)
 assert.equal((await app.inject({method:'PUT',url:a+'/1',payload:p})).statusCode,200)
 assert.equal((await app.inject({method:'PUT',url:a+'/1',payload:p})).statusCode,409)
 await post(a+'/runs/'+first.id+'/confirm',undefined,409)
 const second=await post(a+'/2/preview')
 const path='/runs/'+second.id
 await post(b+path+'/confirm',undefined,409)
 await post(a+path+'/confirm')
 assert.equal((await app.inject(b+path+'/devices.json')).statusCode,404)
 await post('/api/models',[valve],409)
 const backup=(await app.inject(a+'/backup')).json()
 await post(base,backup)
 await app.close()
 app=await build(file)
 assert.equal((await app.inject('/api/state')).json().projects.length,3)
 const tags=(await app.inject(a+path+'/devices.json')).json()[1].tags
 for(const row of second.rows)assert.deepEqual(tags[row.id],row.proposed)
 assert.ok((await app.inject('/openapi.json')).json().paths[base])
 await app.close()
})
