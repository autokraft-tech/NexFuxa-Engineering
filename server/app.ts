import Fastify from 'fastify'
import swagger from '@fastify/swagger'
import assets from '@fastify/static'
import {DatabaseSync,type SQLInputValue} from 'node:sqlite'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {z} from 'zod'
import {model,project,type Project} from '../packages/contracts/index.ts'
import {members,preview,key} from '../packages/engineering-core/index.ts'
import {connections,bindingCheck,tagCSV} from '../packages/fuxa-adapter/index.ts'
import valve from '../valve.v1.json' with {type:'json'}

const encode=JSON.stringify
function requireValue(ok:unknown,message:string,statusCode=409):asserts ok{
 if(!ok)throw Object.assign(Error(message),{statusCode})
}
export async function build(file=':memory:',logger=false){
 const db=new DatabaseSync(file)
 const all=(sql:string,...args:SQLInputValue[])=>db.prepare(sql).all(...args) as Record<string,string>[]
 const run=(sql:string,...args:SQLInputValue[])=>db.prepare(sql).run(...args)
 function transaction<T>(fn:()=>T){
 db.exec('BEGIN IMMEDIATE')
 try{const value=fn();db.exec('COMMIT');return value}catch(e){db.exec('ROLLBACK');throw e}
 }
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS schema_migrations(version TEXT PRIMARY KEY)')
 transaction(()=>{
 for(const name of readdirSync('server/sql').filter(n=>n.endsWith('.sql')).sort()){
 if(all('SELECT 1 FROM schema_migrations WHERE version=?',name).length)continue
 db.exec(readFileSync('server/sql/'+name,'utf8'))
 run('INSERT INTO schema_migrations VALUES (?)',name)
 }
 run('INSERT OR IGNORE INTO models(key,body) VALUES(?,?)',key(valve),encode(valve))
 })
 const app=Fastify({ajv:{customOptions:{allowUnionTypes:true,removeAdditional:false,coerceTypes:false}},logger,bodyLimit:32*1024*1024})
 app.addHook('onClose',async()=>db.close())
 app.addHook('onRequest',async(req,reply)=>{
 const host=req.headers.host
 if(!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host??'')||req.headers['sec-fetch-site']==='cross-site'||req.headers.origin&&req.headers.origin!=='http://'+host)return reply.code(403).send({message:'仅限本机同源访问'})
 reply.header('X-Content-Type-Options','nosniff').header('X-Frame-Options','DENY')
 })
 app.setErrorHandler((error:Error & {statusCode?:number},req,reply)=>{
 reply.code(error.statusCode??400).send({message:error.message})
 })
 await app.register(swagger,{openapi:{info:{title:'Engineering',version:'1.0.0'}}})
 app.get('/health',async()=>({ok:!!all('SELECT 1').length}))
 app.get('/openapi.json',async()=>app.swagger())
 function catalog(){return all('SELECT body FROM models').map(r=>model.parse(JSON.parse(r.body)))}
 function publish(input:unknown,reuse=false){
 const m=model.parse(input);members(m)
 const k=key(m),existing=all('SELECT body FROM models WHERE key=?',k)[0]
 if(existing)requireValue(reuse&&isDeepStrictEqual(JSON.parse(existing.body),m),'已发布版本不可修改 '+k)
 else run('INSERT INTO models(key,body) VALUES(?,?)',k,encode(m))
 }
 function current(id:string,rev?:number){
 const row=all('SELECT * FROM projects JOIN revisions ON projects.id=revisions.project AND projects.rev=revisions.rev WHERE id=?',id)[0]
 requireValue(row,'工程不存在',404)
 requireValue(rev===undefined||Number(row.rev)===rev,'版本已变化，请刷新并重新预览')
 return {id,rev:Number(row.rev),...project.parse(JSON.parse(row.body))}
 }
 function used(p:Project){
 const keys=new Set(p.instances.filter(i=>i.valueKind!=='primitive').map(i=>i.model))
 const models=catalog().filter(m=>keys.has(key(m)))
 requireValue(models.length===keys.size,'模型版本不存在')
 return models
 }
 function save(id:string,rev:number,p:Project){
 connections(p.devices)
 const models=used(p)
 if(p.devices.length||!p.instances.length)preview({models,instances:p.instances},p.devices)
 if(!rev)run('INSERT INTO projects VALUES(?,1)',id)
 else{current(id,rev);run('UPDATE projects SET rev=rev+1 WHERE id=?',id)}
 run('INSERT INTO revisions VALUES(?,?,?)',id,rev+1,encode(p))
 run('DELETE FROM refs WHERE project=?',id)
 for(const i of p.instances)if(i.valueKind!=='primitive')run('INSERT INTO refs VALUES(?,?,?)',id,i.model!,i.tagPrefix)
 return current(id)
 }
 app.get('/api/state',async()=>({
 projects:all("SELECT id,projects.rev,json_extract(body,'$.name') name FROM projects JOIN revisions ON id=project AND projects.rev=revisions.rev"),
 models:all('SELECT * FROM models').map(r=>({model:JSON.parse(r.body),archived:!!r.archived})),refs:all('SELECT * FROM refs')
 }))
 const body=(schema:z.ZodType)=>({schema:{body:z.toJSONSchema(schema,{io:'input',target:'draft-7',unrepresentable:'any'})}})
 app.post('/api/models',body(z.array(model)),async req=>transaction(()=>{
 for(const m of z.array(model).min(1).parse(req.body))publish(m)
 return {ok:true}
 }))
 app.route<{Params:{key:string}}>({method:['DELETE','PATCH'],url:'/api/models/:key',handler:async req=>transaction(()=>{
 const k=req.params.key
 if(req.method==='DELETE'){
 requireValue(k!==key(valve)&&!all('SELECT 1 FROM refs WHERE model=?',k).length,'内置或被引用的模型不能删除')
 run('DELETE FROM models WHERE key=?',k)
 }else run('UPDATE models SET archived=1-archived WHERE key=?',k)
 return {ok:true}
 })})
 const initial=project.extend({models:z.array(model).optional()})
 app.post('/api/projects',body(initial),async req=>transaction(()=>{
 const p=initial.parse(req.body)
 for(const m of p.models??[])publish(m,true)
 return save(crypto.randomUUID(),0,project.parse(p))
 }))
 type Route={Params:{id:string,rev:string,run:string,format:string}}
 const base='/api/projects/:id'
 app.get<Route>(base,async req=>current(req.params.id))
 app.get<Route>(base+'/backup',async req=>{
 const p=current(req.params.id)
 return {...p,models:used(p)}
 })
 app.get<Route>(base+'/snapshots',async req=>all('SELECT rev FROM revisions WHERE project=? ORDER BY rev DESC',req.params.id))
 app.get<Route>(base+'/snapshots/:rev',async req=>{
 const r=all('SELECT body FROM revisions WHERE project=? AND rev=?',req.params.id,req.params.rev)[0]
 requireValue(r,'快照不存在',404);return JSON.parse(r.body)
 })
 app.put<Route>(base+'/:rev',body(project),async req=>transaction(()=>save(req.params.id,Number(req.params.rev),project.parse(req.body))))
 app.delete<Route>(base+'/:rev',async req=>transaction(()=>{
 current(req.params.id,Number(req.params.rev));run('DELETE FROM projects WHERE id=?',req.params.id)
 return {ok:true}
 }))
 app.post<Route>(base+'/:rev/preview',async req=>transaction(()=>{
 const p=current(req.params.id,Number(req.params.rev)),models=used(p)
 const result=preview({...p,models},p.devices)
 requireValue(result.rows.length,'没有可生成的实例')
 const id=crypto.randomUUID(),checks=bindingCheck(p,result)
 run('INSERT INTO runs(id,project,rev,models,result) VALUES(?,?,?,?,?)',id,p.id,p.rev,encode(models),encode({...result,checks}))
 return {id,rows:result.rows,checks}
 }))
 app.get<Route>(base+'/runs',async req=>all('SELECT id,rev,created,confirmed FROM runs WHERE project=? ORDER BY rowid DESC',req.params.id))
 app.post<Route>(base+'/runs/:run/confirm',async req=>transaction(()=>{
 const {id,run:r}=req.params
 const p=current(id)
 requireValue(run('UPDATE runs SET confirmed=CURRENT_TIMESTAMP WHERE id=? AND project=? AND rev=? AND confirmed IS NULL',r,id,p.rev).changes,'预览已过期或已经确认')
 return {ok:true}
 }))
 app.get<Route>(base+'/runs/:run/:format',async(req,reply)=>{
 const {id,run:r,format}=req.params
 const row=all('SELECT result FROM runs WHERE project=? AND id=? AND confirmed IS NOT NULL',id,r)[0]
 requireValue(row,'无已确认的导出',404)
 const result=JSON.parse(row.result)
 if(format==='tags.csv')return reply.type('text/csv').send(tagCSV(result.rows))
 requireValue(format==='devices.json','格式错误',404)
 return result.devices
 })
 if(existsSync('client/dist'))await app.register(assets,{root:resolve('client/dist')})
 return app
}

