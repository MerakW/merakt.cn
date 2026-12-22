import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import { signalEndpoints } from '../src/lib/paddock-signals'

test('reaction leaderboard shows submitted names and accepts sub-100ms scores', async () => {
 process.env.PAYLOAD_SECRET ||= 'reaction-unit-test'
 const body = Buffer.from(JSON.stringify({ticket:randomUUID(),started:Date.now()-7000,delay:200})).toString('base64url')
 const token = `${body}.${createHmac('sha256',process.env.PAYLOAD_SECRET).update(body).digest('base64url')}`
 let saved: unknown
 const payload = {
  config:{serverURL:'https://example.test'},
  count:async()=>({totalDocs:0}),
  create:async(input:unknown)=>{saved=input},
  find:async()=>({docs:[{id:1,value:42,name:'Fast driver',approved:false}]}),
 }
 const request = (ms:number) => {
  const web = new Request('https://example.test/api/paddock-signals/send',{method:'POST',headers:{origin:'https://example.test','content-type':'application/json','x-real-ip':String(ms)},body:JSON.stringify({kind:'reaction',ms,name:'Fast driver',token})})
  return {payload,headers:web.headers,body:web.body} as unknown as PayloadRequest
 }
 const accepted = await signalEndpoints[1].handler(request(42))
 assert.equal(accepted.status,201)
 assert.equal((saved as {data:{value:number}}).data.value,42)
 assert.equal((await signalEndpoints[1].handler(request(-1))).status,400)
 const response = await signalEndpoints[0].handler({payload} as unknown as PayloadRequest)
 assert.equal((await response.json()).allTime.name,'Fast driver')
})

test('post-ack stores a radio acknowledgment for a published post and reports count', async () => {
 process.env.PAYLOAD_SECRET ||= 'reaction-unit-test'
 let created: unknown
 const payload = {
  config:{serverURL:'https://example.test'},
  count:async(args:{collection:string}) => args.collection === 'posts' ? {totalDocs:1} : {totalDocs:3},
  create:async(input:unknown)=>{created=input},
 }
 const postWeb = new Request('https://example.test/api/paddock-signals/send',{
  method:'POST',
  headers:{origin:'https://example.test','content-type':'application/json','x-real-ip':'10.0.0.2'},
  body:JSON.stringify({kind:'post-ack',slug:'my-post'}),
 })
 const res = await signalEndpoints[1].handler({payload,headers:postWeb.headers,body:postWeb.body} as unknown as PayloadRequest)
 assert.equal(res.status,201)
 assert.equal((await res.json()).count,3)
 assert.equal((created as {data:{kind:string;subject:string}}).data.kind,'radio')
 assert.equal((created as {data:{kind:string;subject:string}}).data.subject,'post:my-post')

 const getRes = await signalEndpoints[2].handler({payload,url:'https://example.test/api/paddock-signals/post?slug=my-post'} as unknown as PayloadRequest)
 assert.equal(getRes.status,200)
 assert.equal((await getRes.json()).count,3)
})
