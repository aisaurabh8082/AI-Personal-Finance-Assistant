import { createRequire } from 'node:module'
import { once } from 'node:events'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { capture, encode, root, work } from './capture.mjs'
import { tour } from './tour.mjs'

const backend = createRequire(resolve(root,'../backend/package.json'))
backend('./tests/guard.cjs')
const { prisma } = backend('./dist/config/prisma')
const app = backend('./dist/app').default
const express = backend('express')
const { chromium, expect } = createRequire(resolve(root,'../frontend/package.json'))('@playwright/test')
const dry = process.argv.includes('--check')
const password = randomUUID()+'Aa!'
const email = 'tour.'+randomUUID().slice(0,8)+'@example.test'
const phone = '9876543210'
const uiOrigin = 'http://127.0.0.1:15173'
const apiOrigin = 'http://127.0.0.1:15000'
const servers=[]
let browser, page, ok=false
const guard = async () => assert.deepEqual(await prisma.$queryRaw`SELECT current_database() AS db, current_user AS role`,
  [{db:'ai_finance_assistant_test',role:'auth_test'}])
try {
  await guard()
  const site = resolve(root,'../frontend/node_modules/auth-site')
  const ui = express().get('/__tour',(_,res)=>res.sendFile(join(root,'stage.html')))
    .use(express.static(site)).use((_,res)=>res.sendFile('index.html',{root:site}))
  for (const [server,port] of [[app,15000],[ui,15173]]) {
    const listener=server.listen(port,'127.0.0.1')
    servers.push(listener)
    await once(listener,'listening')
  }
  browser = await chromium.launch({headless:true})
  const context = await browser.newContext({viewport:{width:1920,height:1080}, timezoneId:'Asia/Kolkata',
    locale:'en-IN', reducedMotion:'no-preference', deviceScaleFactor:1})
  page = await context.newPage()
  page.setDefaultTimeout(12000)
  await page.addInitScript(() => {
    if (self === top) return
    document.addEventListener('DOMContentLoaded',()=>{
      const style=document.createElement('style')
      style.textContent='input[type=password],input[type=tel],input[type=email]{-webkit-text-security:disc!important} .account small,.profile small{filter:blur(9px)}'
      document.head.append(style)
    })
    for (const event of ['mousemove','mousedown','mouseup']) document.addEventListener(event,e=>{
      const cursor=parent.document.querySelector('#cursor')
      const rect=frameElement.getBoundingClientRect()
      cursor.style.left=rect.left+e.clientX+'px'
      cursor.style.top=rect.top+e.clientY+'px'
      cursor.classList.toggle('down',event==='mousedown')
    },true)
  })
  await page.goto(uiOrigin+'/__tour')
  const f = page.frames().find(frame=>frame.parentFrame())
  await f.getByLabel('Full name').waitFor()
  const film = await capture(page,dry)
  const get = async path=>{
    const response=await context.request.get(apiOrigin+'/api'+path)
    assert.equal(response.status(),200,path)
    return (await response.json()).data
  }
  const overdue = async () => {
    await guard()
    const user=await prisma.user.findUniqueOrThrow({where:{email}})
    const date=new Date(new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'}))
    const old=new Date(date.valueOf()-86400000*5)
    await prisma.financialGoal.create({data:{userId:user.id,name:'Workshop pass',category:'EDUCATION',
      targetAmount:'4500',targetDate:new Date(date.valueOf()-86400000),createdAt:old}})
  }
  await tour({page,f,film,expect,get,dry,email,password,phone,overdue})
  await film.stop()
  ok=true
} catch(error) {
  // Never dump Playwright traces, request bodies, credentials or environment variables.
  const location = String(error.stack).split('\n').filter(l=>l.includes('demo/')||l.includes('demo\\')).slice(-4)
  const message=String(error.message).replaceAll(password,'[hidden]').replaceAll(email,'[hidden]').split('\n').slice(0,4).join(' ')
  console.error('Tour failed:',message.slice(0,270),location)
  mkdirSync(work,{recursive:true})
  if(page) await page.screenshot({path:join(work,'failure.png')}).catch(()=>{})
  process.exitCode=1
} finally {
  await browser?.close()
  for(const server of servers){server.closeAllConnections();server.close()}
  await prisma.$disconnect()
}
if(ok && !dry) encode()
if(ok && dry) console.log('Rehearsal passed')
