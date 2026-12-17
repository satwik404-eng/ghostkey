import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'

async function draw(page: Page) {
  const canvas=page.getByRole('img',{name:/Gesture drawing canvas/})
  const box=await canvas.boundingBox()
  if (!box) throw new Error('Gesture canvas has no bounds')
  await page.mouse.move(box.x+40,box.y+55)
  await page.mouse.down()
  for(let i=1;i<=25;i++){
    await page.mouse.move(box.x+40+6*i,box.y+55+25*Math.sin(i/4))
  }
  await page.mouse.up()
}

test('command centre desktop and narrow navigation are accessible',async({page})=>{
  const runtimeErrors:string[]=[]
  page.on('pageerror', error=>runtimeErrors.push(error.message))
  await page.goto('/workspace')
  await expect(page.getByRole('heading',{name:'Command Centre'})).toBeVisible()
  await expect(page.getByText('LOCAL ONLINE')).toBeVisible()
  await expect(page.getByRole('link',{name:'Record a gesture'})).toBeVisible()
  const desktop=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()
  expect(desktop.violations).toEqual([])
  await page.setViewportSize({width:390,height:844})
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.getByRole('button',{name:'Open navigation'}).click()
  await page.getByRole('link',{name:'Data Laboratory',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Data Laboratory'})).toBeVisible()
  const mobile=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()
  expect(mobile.violations).toEqual([])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(runtimeErrors).toEqual([])
})

test('the overview demonstrates the same public outcome for normal and distress',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'Access under pressure'})).toBeVisible()
  await expect(page.getByText('Access denied',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Normal gesture'}).click()
  await expect(page.getByText('Access granted',{exact:true})).toBeVisible()
  await expect(page.getByText('No distress alert',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Distress gesture'}).press('Enter')
  await expect(page.getByText('Access granted',{exact:true})).toBeVisible()
  await expect(page.getByText('Distress alert',{exact:true})).toBeVisible()
  const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()
  expect(accessibility.violations).toEqual([])
  await page.setViewportSize({width:390,height:844})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('record, persist, inspect, replay, augment and delete a stroke',async({page})=>{
  await page.goto('/lab')
  await expect(page.getByRole('combobox',{name:'Gesture class',exact:true})).toHaveValue('normal')
  await draw(page)
  await page.getByRole('button',{name:'Save recording'}).click()
  await expect(page.getByText('Recording saved locally.')).toBeVisible()
  await page.reload()
  await page.getByRole('button',{name:'Inspect',exact:true}).first().click()
  await page.getByRole('button',{name:'Replay recording'}).click()
  await page.getByRole('button',{name:'Preview on trajectory'}).click()
  await expect(page.getByText('Solid = original. Dashed = generated variants.')).toBeVisible()
  await page.getByRole('button',{name:'Delete recording'}).click()
  await page.getByRole('button',{name:'Confirm deletion'}).click()
  await expect(page.getByText('Recording deleted.')).toBeVisible()
})

test('a keyboard-armed air mouse draws without pressing a pointer button',async({page})=>{
  await page.goto('/lab')
  const toggle=page.getByRole('checkbox',{name:'Hover to draw (air mouse)'})
  await toggle.press('Space')
  const canvas=page.getByRole('img',{name:/Gesture drawing canvas/})
  const box=await canvas.boundingBox()
  if(!box) throw new Error('Gesture canvas has no bounds')
  await page.mouse.move(box.x+40,box.y+55)
  await expect(page.getByRole('button',{name:'Save recording'})).toBeDisabled()
  await page.getByRole('button',{name:'Arm hover drawing'}).press('Enter')
  for(let i=1;i<=22;i++) {
    await page.mouse.move(box.x+40+6*i,box.y+55+22*Math.sin(i/4))
  }
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button',{name:'Save recording'})).toBeEnabled()
  await page.getByRole('button',{name:'Save recording'}).press('Enter')
  await expect(page.getByText('Recording saved locally.')).toBeVisible()
})

test('public denial and private live audit arrive in separate browser contexts',async({browser})=>{
  const adminContext=await browser.newContext()
  const publicContext=await browser.newContext()
  try {
    const admin=await adminContext.newPage(), terminal=await publicContext.newPage()
    const origin=process.env.GHOSTKEY_E2E_URL ?? 'http://127.0.0.1:8791'
    await admin.goto(origin+'/admin')
    await expect(admin.getByRole('heading',{name:'Administrator unlock'})).toBeVisible()
    await admin.getByLabel('Administrator key').fill(process.env.GHOSTKEY_E2E_KEY ?? 'browser-test-only')
    await admin.getByRole('button',{name:'Unlock console'}).click()
    await expect(admin.getByText('LIVE LINK')).toBeVisible()
    await terminal.goto(origin+'/terminal')
    await draw(terminal)
    await expect(terminal.getByText('ACCESS DENIED',{exact:true})).toBeVisible()
    await expect(admin.getByRole('cell',{name:'Denied',exact:true}).first()).toBeVisible()
    await admin.getByRole('button',{name:'Inspect',exact:true}).first().click()
    await expect(admin.getByText('No model was active for this attempt.')).toBeVisible()
    await admin.getByRole('button',{name:'Lock console'}).click()
    await expect(admin.getByRole('heading',{name:'Administrator unlock'})).toBeVisible()
  } finally { await adminContext.close(); await publicContext.close() }
})

test('training, metrics, model activation and digital twin routes work',async({page,request})=>{
  const names=['normal','distress','invalid']
  for(const [idx,kind] of names.entries()) for(let sample=0;sample<6;sample++){
    const points=Array.from({length:30},(_,i)=>{
      const z=i/29
      return {x:idx===1?100+54*Math.sin(6.28*z):65+(idx===2?25:145)*z,
        y:idx===1?100-54*Math.cos(6.28*z):80+(idx===2?120*z:30*Math.sin(6.28*z))+sample*.31,t:i*(13+sample*.18)}
    })
    expect((await request.post('/api/samples',{data:{points,class_id:kind,session_id:'primary'}})).status()).toBe(201)
  }
  await page.goto('/foundry')
  await expect(page.getByText('LIVE LINK')).toBeVisible()
  await page.getByRole('combobox',{name:'Architecture',exact:true}).selectOption('cnn')
  await page.getByRole('spinbutton',{name:'Epochs',exact:true}).fill('3')
  await page.getByRole('button',{name:'Start experiment'}).click()
  await expect(page.getByRole('link',{name:'Open results'}).first()).toBeVisible({timeout:30_000})
  await page.getByRole('link',{name:'Open results'}).first().click()
  await expect(page.getByRole('heading',{name:'Confusion matrix'})).toBeVisible()
  await page.getByRole('button',{name:'Activate model'}).click()
  await expect(page.getByText('ACTIVE',{exact:true})).toBeVisible()
  await page.goto('/twin')
  await expect(page.getByText('SIMULATION',{exact:true})).toBeVisible()
  await page.getByRole('slider',{name:'pitch',exact:true}).press('End')
  await expect(page.getByText('60.0°',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Reset orientation'}).click()
  await page.goto('/hardware')
  await expect(page.getByRole('heading',{name:'Offline inference path'})).toBeVisible()
})
