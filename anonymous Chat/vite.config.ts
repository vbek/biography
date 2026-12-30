import {defineConfig, type Plugin} from 'vite'
import react from '@vitejs/plugin-react'

// Only in builds: the dev server needs inline scripts for hot reload.
const csp = (): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' blob: data:",
          "media-src 'self' blob: mediastream:",
          "connect-src 'self' blob: data: wss:",
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'none'"
        ].join('; ')
      }
    }
  ]
})

// Relative base: works at a domain root, and in a subfolder.
export default defineConfig({base: './', plugins: [react(), csp()]})
