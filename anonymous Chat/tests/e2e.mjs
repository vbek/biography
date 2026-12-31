// Runs separate browsers against the built app, over the real public relays.
//   node tests/e2e.mjs            all suites at the same time
//   node tests/e2e.mjs messages   one suite: messages, calls, group or safari
// The safari suite needs `npx playwright install webkit` once.
// The microphone is a generated tone (headless Chrome on macOS cannot open even a
// fake one), so check a real microphone by hand.
import assert from 'node:assert/strict'
import {createHash, randomBytes} from 'node:crypto'
import {spawn} from 'node:child_process'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {chromium, webkit} from 'playwright'
import {preview} from 'vite'

const suites = ['messages', 'calls', 'group', 'safari']
const suite = process.argv[2]
if (!suite) {
  const codes = await Promise.all(
    suites.map(
      name =>
        new Promise(done => {
          let output = ''
          const child = spawn(process.execPath, [process.argv[1], name])
          child.stdout.on('data', data => (output += data))
          child.stderr.on('data', data => (output += data))
          child.on('close', code => {
            console.log(`--- ${name}: ${code ? 'FAILED' : 'passed'}\n${output}`)
            done(code)
          })
        })
    )
  )
  process.exit(codes.some(Boolean) ? 1 : 0)
}

const shots = `tests/shots/${suite}`
await mkdir(shots, {recursive: true})
const port = 4180 + suites.indexOf(suite)
const server = await preview({preview: {port, strictPort: true}, logLevel: 'warn'})
const base = `http://localhost:${port}/`
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--auto-select-desktop-capture-source=Entire screen'
  ]
})
const phone = {viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true}
const errors = []
const open = async (label, options = {}, url = base) => {
  const context = await browser.newContext({
    permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'],
    ...options
  })
  context.setDefaultTimeout(20_000)
  await context.addInitScript(() => {
    if (!navigator.mediaDevices) return
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async ({audio, video}) => {
      const stream = video ? await real({video}) : new MediaStream()
      if (audio) {
        const ctx = new AudioContext()
        const tone = ctx.createOscillator()
        const out = ctx.createMediaStreamDestination()
        tone.connect(out)
        tone.start()
        stream.addTrack(out.stream.getAudioTracks()[0])
      }
      return stream
    }
  })
  const page = await context.newPage()
  page.on('pageerror', err => errors.push(`${label}: ${err.message}`))
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(`${label} console: ${msg.text()}`)
  })
  await page.goto(url)
  return page
}
const step = async (name, run) => {
  const from = Date.now()
  await run()
  console.log(`ok  ${name} (${((Date.now() - from) / 1000).toFixed(1)} s)`)
}
const button = (page, name) => page.getByRole('button', {name, exact: true})
const slow = {timeout: 20_000}
const sees = (page, text) => page.locator('.messages').getByText(text).first().waitFor(slow)
const say = async (page, text) => {
  await page.getByRole('textbox', {name: 'Message'}).fill(text)
  await button(page, 'Send').click()
}
const introduce = async (page, name) => {
  await page.getByLabel('Your name in this app').fill(name)
  await button(page, 'Continue').click()
}
const join = async (page, name) => {
  await page.getByLabel('Your name in this app').fill(name)
  await button(page, 'Join').click()
}
const tags = async page =>
  (await page.locator('.tile .tag').allInnerTexts()).map(text => text.trim())
/** Videos on the page that are really showing moving frames. */
const playing = (page, count) =>
  page.waitForFunction(
    n =>
      [...document.querySelectorAll('.tile video')].filter(
        v => !v.hidden && v.videoWidth > 0 && v.currentTime > 0.3
      ).length === n,
    count,
    slow
  )

try {
  const a = await open('A')
  let b
  let link
  if (suite !== 'group' && suite !== 'safari') {
    await step('A creates a chat and gets a QR code', async () => {
      await a.getByRole('button', {name: 'New chat'}).last().click()
      await introduce(a, 'Asha')
      await a.getByRole('button', {name: /Chat with one person/}).click()
      await button(a, 'Copy link').click()
      await a.getByText('Link copied').waitFor()
      link = await a.evaluate(() => navigator.clipboard.readText())
      assert.match(link, /#\/join\/d[\w-]{44}$/)
      await a.screenshot({path: `${shots}/qr.png`})
      const qr = await a.locator('canvas.qr').evaluate(c => c.toDataURL().split(',')[1])
      const {default: jsQR} = await import('jsqr')
      const pixels = await a.locator('canvas.qr').evaluate(c => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height)
        return {w: d.width, h: d.height, data: [...d.data]}
      })
      assert.ok(qr)
      assert.equal(jsQR(new Uint8ClampedArray(pixels.data), pixels.w, pixels.h)?.data, link)
      await button(a, 'Close').click()
    })
    await step('A writes before anyone has joined', () => say(a, 'written early'))

    b = await open('B', phone, link)
    await step('B joins by link and gets the early message', async () => {
      await b.getByLabel('Your name in this app').waitFor()
      assert.ok(!b.url().includes('join'), 'key is removed from the address bar')
      await join(b, 'Bina')
      await sees(b, 'written early')
      await a.getByText('Online').waitFor(slow)
      await a.locator('.bar .who').getByText('Bina').waitFor(slow)
      await sees(a, /Delivered/)
    })
    await step('B replies', async () => {
      await say(b, 'hello from B')
      await sees(a, 'hello from B')
    })

  }
  if (suite === 'messages') {
    const hash = data => createHash('sha256').update(data).digest('hex')
    const download = async (page, card) => {
      const [file] = await Promise.all([
        page.waitForEvent('download', slow),
        card.getByRole('button', {name: 'Save', exact: true}).click()
      ])
      return hash(await readFile(await file.path()))
    }
    await step('photo arrives by itself and saves intact', async () => {
      await a.getByLabel('Send photos or videos').setInputFiles('public/icon-512.png')
      await b.locator('.media img').waitFor(slow)
      const got = await download(b, b.locator('.file').first())
      assert.equal(got, hash(await readFile('public/icon-512.png')))
      await b.screenshot({path: `${shots}/chat-phone.png`})
    })
    await step('60 MB file waits for a tap, then arrives intact', async () => {
      const big = randomBytes(60 * 1024 * 1024 + 123)
      await writeFile(`${shots}/big.bin`, big)
      await a.getByLabel('Send files').setInputFiles(`${shots}/big.bin`)
      const card = b.locator('.file').nth(1)
      await card.getByRole('button', {name: 'Download'}).click(slow)
      await card.getByRole('button', {name: 'Save', exact: true}).waitFor({timeout: 30_000})
      assert.equal(await download(b, card), hash(big))
    })
    await step('B reloads: saved files stay, history stays', async () => {
      await b.reload()
      await b.locator('.chats button').first().click()
      await b.locator('.media img[src^="blob:"]').waitFor(slow)
      await sees(b, 'written early')
    })
    await step('message sent while B is offline arrives later', async () => {
      await b.goto('about:blank')
      await a.getByText('Offline').waitFor(slow)
      await say(a, 'sent while away')
      await b.goto(base)
      await b.locator('.chats button').first().click()
      await sees(b, 'sent while away')
      assert.equal(await b.locator('.messages').getByText('sent while away').count(), 1)
    })
    await step('waiting messages and files reach someone who returns on a new device', async () => {
      const old = await open('Old', {}, base)
      await old.getByRole('button', {name: 'New chat'}).last().click()
      await introduce(old, 'Old')
      await old.getByRole('button', {name: /Chat with one person/}).click()
      await button(old, 'Copy link').click()
      await old.getByText('Link copied').waitFor()
      const invite = await old.evaluate(() => navigator.clipboard.readText())
      await button(old, 'Close').click()
      const first = await open('First', {}, invite)
      await join(first, 'Dipa')
      await old.getByText('Online', {exact: true}).waitFor(slow)
      await say(old, 'got this one')
      await sees(first, 'got this one')
      await sees(old, /Delivered/)
      await first.context().close()
      await old.getByText('Offline').waitFor(slow)
      await say(old, 'sent to the old device')
      await old.getByLabel('Send files').setInputFiles('index.html')
      const second = await open('Second', {}, invite)
      await join(second, 'Dipa')
      await sees(second, 'sent to the old device')
      await second.locator('.file').getByRole('button', {name: 'Save', exact: true}).waitFor(slow)
      await old.getByText(/Waiting/).waitFor({state: 'detached', ...slow})
      assert.equal(await second.locator('.messages').getByText('got this one').count(), 0)
      await old.context().close()
      await second.context().close()
    })
    await step('unsaved file is gone after reload but can be fetched again', async () => {
      await a.getByLabel('Send files').setInputFiles('index.html')
      const card = b.locator('.file').nth(2)
      await card.getByRole('button', {name: 'Save', exact: true}).waitFor(slow)
      await b.reload()
      await b.locator('.chats button').first().click()
      await card.getByRole('button', {name: 'Download'}).waitFor()
      await b.getByText('Online', {exact: true}).waitFor(slow)
      await card.getByRole('button', {name: 'Download'}).click()
      await card.getByRole('button', {name: 'Save', exact: true}).waitFor(slow)
    })
  }
  if (suite === 'calls') {
    await step('video call connects both ways', async () => {
      await button(a, 'Video call').click()
      await button(b, 'Answer with video').click(slow)
      await Promise.all([playing(a, 2), playing(b, 2)])
      for (const page of [a, b]) {
        const fits = await page.locator('.tile video').evaluateAll(all =>
          all.map(v => {
            const own = v.closest('.tile').dataset.self
            const shape = v.clientWidth / v.clientHeight / (v.videoWidth / v.videoHeight)
            return getComputedStyle(v).objectFit === 'contain' && (!own || Math.abs(shape - 1) < 0.05)
          })
        )
        assert.deepEqual(fits, [true, true], 'the whole picture is visible')
      }
      assert.deepEqual(await tags(a), ['Bina'])
      assert.deepEqual(await tags(b), ['Asha'])
      await a.screenshot({path: `${shots}/call-desktop.png`})
      await b.screenshot({path: `${shots}/call-phone.png`})
    })
    await step('camera off and on again', async () => {
      await button(b, 'Turn camera off').click()
      await playing(a, 1)
      await button(b, 'Turn camera on').click()
      await Promise.all([playing(a, 2), playing(b, 2)])
      await a.waitForTimeout(500)
      const at = await a.locator('.tile:not([data-self]) video').evaluate(v => v.currentTime)
      await a.waitForTimeout(1500)
      const later = await a.locator('.tile:not([data-self]) video').evaluate(v => v.currentTime)
      assert.ok(later > at, 'remote video keeps moving')
    })
    await step('hanging up ends it for both', async () => {
      await button(b, 'Leave call').click()
      await a.locator('.call').waitFor({state: 'detached', ...slow})
      await sees(a, /Call ended/)
    })
    await step('voice call, upgraded to video', async () => {
      await button(b, 'Voice call').click()
      await button(a, 'Answer with voice').click(slow)
      await a.waitForFunction(
        () => document.querySelector('.tile:not([data-self]) video')?.srcObject?.getAudioTracks().length,
        null,
        slow
      )
      await button(a, 'Turn camera on').click()
      await playing(b, 1)
      await button(a, 'Leave call').click()
      await b.locator('.call').waitFor({state: 'detached', ...slow})
    })
    await step('declined call can still be joined', async () => {
      await button(a, 'Voice call').click()
      await button(b, 'Decline').click(slow)
      await button(b, 'Join with voice').click(slow)
      await b.locator('.call').waitFor()
      await button(b, 'Leave call').click()
      await a.locator('.call').waitFor({state: 'detached', ...slow})
    })
    await step('a third person is kept out of a one-to-one chat', async () => {
      const x = await open('X', {}, link)
      await join(x, 'Intruder')
      await x.getByText('This chat already has two people').waitFor(slow)
      await x.context().close()
    })
  }
  if (suite === 'group') {
    const c = await open('C')
    b = await open('B', phone)
    await step('group of three: messages and video conference', async () => {
      await button(a, 'New chat').first().click()
      await introduce(a, 'Asha')
      await a.getByRole('button', {name: /Start a group/}).click()
      await a.getByLabel('Group name').fill('Family & friends')
      await button(a, 'Create group').click()
      await button(a, 'Copy link').click()
      await a.getByText('Link copied').waitFor()
      const group = await a.evaluate(() => navigator.clipboard.readText())
      await button(a, 'Close').click()
      await b.goto(group)
      await join(b, 'Bina')
      // C uses the paste field instead of the link.
      await button(c, 'Join with a code').first().click()
      await c.getByLabel('Invite link').fill(group)
      await button(c, 'Join').click()
      await c.getByText('Join Family & friends').waitFor()
      await join(c, 'Chandra')
      await Promise.all([a, b, c].map(p => p.getByText('2 online').waitFor(slow)))
      await say(c, 'hi all')
      await Promise.all([a, b].map(p => sees(p, 'hi all')))
      await button(a, 'Video call').click()
      await button(b, 'Answer with video').click(slow)
      await button(c, 'Answer with video').click(slow)
      await Promise.all([a, b, c].map(p => playing(p, 3)))
      assert.deepEqual((await tags(a)).sort(), ['Bina', 'Chandra'])
      await a.screenshot({path: `${shots}/conference-desktop.png`})
      await b.screenshot({path: `${shots}/conference-phone.png`})
    })
    await step('a blank name shows the made-up one, until you rename the person', async () => {
      const d = await open('D')
      await button(d, 'New chat').first().click()
      const made = await d.getByLabel('Your name in this app').getAttribute('placeholder')
      await introduce(d, '')
      await d.getByRole('button', {name: /Chat with one person/}).click()
      await button(d, 'Copy link').click()
      await d.getByText('Link copied').waitFor()
      const e = await open('E', {}, await d.evaluate(() => navigator.clipboard.readText()))
      await button(d, 'Close').click()
      await join(e, '')
      await button(e, 'Video call').click(slow)
      await button(d, 'Answer with video').click(slow)
      await Promise.all([playing(d, 2), playing(e, 2)])
      assert.match(made, /^[A-Z][a-z]+ [A-Z][a-z]+$/)
      assert.deepEqual(await tags(e), [made])
      await button(e, 'Leave call').click()
      await d.locator('.call').waitFor({state: 'detached', ...slow})
      // E's own name for D wins, on E's screen only.
      await e.locator('.bar .who').click()
      await e.getByLabel(/Chat name/).fill('Bijay')
      await button(e, 'Save').click()
      await button(e, 'Close').click()
      await button(d, 'Video call').click()
      await e.getByRole('dialog', {name: 'Incoming call from Bijay'}).waitFor(slow)
      await button(e, 'Answer with video').click()
      await Promise.all([playing(d, 2), playing(e, 2)])
      assert.deepEqual(await tags(e), ['Bijay'])
      assert.notDeepEqual(await tags(d), ['Bijay'])
      await e.screenshot({path: `${shots}/renamed.png`})
      await d.context().close()
      await e.context().close()
    })
    await step('screen sharing reaches everyone', async () => {
      await button(a, 'Share screen').click()
      await Promise.all([b, c].map(p => playing(p, 4)))
      await c.screenshot({path: `${shots}/screen-share.png`})
      await button(a, 'Stop sharing screen').click()
      await Promise.all([b, c].map(p => playing(p, 3)))
    })
    await step('one person leaving does not end the conference', async () => {
      await button(b, 'Leave call').click()
      await Promise.all([a, c].map(p => playing(p, 2)))
      await button(a, 'Leave call').click()
      await button(c, 'Leave call').click()
    })
  }
  if (suite === 'safari') {
    // Both send media at once, which used to make Chrome and Safari drop each other.
    const other = await webkit.launch()
    try {
      const context = await other.newContext(phone)
      context.setDefaultTimeout(20_000)
      // This engine has no fake camera, so draw one.
      await context.addInitScript(() => {
        MediaDevices.prototype.getUserMedia = async () => {
          const canvas = document.createElement('canvas')
          canvas.width = 720
          canvas.height = 1280
          const pen = canvas.getContext('2d')
          let n = 0
          setInterval(() => {
            pen.fillStyle = n++ % 2 ? '#246' : '#247'
            pen.fillRect(0, 0, 720, 1280)
          }, 50)
          const ctx = new AudioContext()
          const tone = ctx.createOscillator()
          const out = ctx.createMediaStreamDestination()
          tone.connect(out)
          tone.start()
          return new MediaStream([...canvas.captureStream(20).getTracks(), ...out.stream.getTracks()])
        }
      })
      const s = await context.newPage()
      await button(a, 'New chat').first().click()
      await introduce(a, 'Asha')
      await a.getByRole('button', {name: /Start a group/}).click()
      await a.getByLabel('Group name').fill('Mixed')
      await button(a, 'Create group').click()
      await button(a, 'Copy link').click()
      await a.getByText('Link copied').waitFor()
      await s.goto(await a.evaluate(() => navigator.clipboard.readText()))
      await button(a, 'Close').click()
      await join(s, 'Sita')
      await a.getByText('1 online').waitFor(slow)
      for (const [from, to] of [[a, s], [s, a]]) {
        await step(`${from === a ? 'Chrome' : 'Safari'} calls, both see and hear`, async () => {
          await button(from, 'Video call').click()
          await button(to, 'Answer with video').click(slow)
          for (const page of [a, s]) {
            await playing(page, 2)
            await page.waitForFunction(
              () => {
                const el = document.querySelector('.tile audio')
                return el?.srcObject?.getAudioTracks().length && !el.paused && el.currentTime > 0.3
              },
              null,
              slow
            )
          }
          const shape = await a.locator('.tile:not([data-self]) video').evaluate(v => v.clientWidth / v.clientHeight)
          assert.ok(Math.abs(shape - 720 / 1280) < 0.02, 'a tall camera is not stretched')
          await button(a, 'Leave call').click()
          await button(s, 'Leave call').click()
          await a.waitForTimeout(500)
        })
      }
    } finally {
      await other.close()
    }
  }
  await a.screenshot({path: `${shots}/chat-desktop.png`})
  console.log(errors.length ? `\nPage errors:\n${errors.join('\n')}` : '\nNo page errors')
} catch (err) {
  console.log(`\nPage errors:\n${errors.join('\n')}`)
  let n = 0
  for (const context of browser.contexts()) {
    for (const page of context.pages()) {
      await page.screenshot({path: `${shots}/fail-${n++}.png`}).catch(() => {})
    }
  }
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
  await server.close()
}
