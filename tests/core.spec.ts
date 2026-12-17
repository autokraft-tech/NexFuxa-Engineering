import {it,expect} from 'vitest'
import {preview,csv} from '../packages/engineering-core/index.ts'
import sample from '../devices.sanitized.json' with {type:'json'}
import {device} from '../packages/contracts/index.ts'
const source=device.array().parse(sample)
import valve from '../valve.v1.json' with {type:'json'}
import {readFileSync} from 'node:fs'
const [i]=csv(readFileSync('valves.csv','utf8'))
it('20k indexed tags and hard cap',()=>{
 const generate=(end:number)=>preview({models:[valve],instances:[{...i,adsSymbol:'GVL.x',tagPrefix:'X',namingTemplate:'',array:{mode:'range',dimensions:[{start:1,end}]}}]},source)
 expect(generate(1000).rows).toHaveLength(20000)
 expect(()=>generate(1001)).toThrow()
})
it('reject address and type conflicts',()=>{
 const devices=structuredClone(source)
 const tags=Object.values(devices[1].tags!)
 tags[0].type='number'
 const run=()=>preview({models:[valve],instances:[i]},devices)
 expect(run).toThrow(/冲突/)
 tags[1].address=tags[0].address
 expect(run).toThrow(/地址冲突/)
})

