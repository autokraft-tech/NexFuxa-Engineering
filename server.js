import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
const files = {'/':'index.html','/app.js':'app.js','/generator.js':'generator.js','/valve.v1.json':'valve.v1.json'}
createServer((req,res)=>{
  if (!Object.hasOwn(files,req.url) || req.headers.host !== '127.0.0.1:4190') return res.writeHead(404).end()
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'")
  res.setHeader('Content-Type', (req.url==='/'?'text/html':req.url.endsWith('.js')?'text/javascript':'application/json')+'; charset=utf-8')
  res.end(readFileSync(new URL(files[req.url],import.meta.url)))
}).listen(4190,'127.0.0.1',()=>console.log('http://127.0.0.1:4190'))
