// Renders public/icon.svg to every PNG size the web app needs.
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'

const icon = await readFile('public/icon.svg', 'utf8')

const browser = await chromium.launch({channel: 'chrome'})
const draw = async (path, svg, size) => {
  const page = await browser.newPage({viewport: {width: size, height: size}})
  await page.setContent(
    `<style>body{margin:0;background:transparent}
     svg{display:block;width:${size}px;height:${size}px}</style>${svg}`
  )
  await page.screenshot({path, omitBackground: true})
  await page.close()
}

await draw('public/icon-192.png', icon, 192)
await draw('public/icon-512.png', icon, 512)
await browser.close()
