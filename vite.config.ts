import react from '@vitejs/plugin-react'
import type { Connect, Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * Sends /editor to /editor/ when the site is run from this machine. A static host
 * does this by itself for a folder that has an index.html; Vite's servers do not.
 */
function editorAddress(): Plugin {
  // `base` is the folder the site is served from: "/" unless the build was told otherwise.
  const redirect =
    (base: string): Connect.NextHandleFunction =>
    (request, response, next) => {
      const [path, query] = (request.url ?? '').split('?')
      if (path !== `${base}editor`) return next()
      response.writeHead(302, { Location: query ? `${path}/?${query}` : `${path}/` })
      response.end()
    }
  return {
    name: 'editor-address',
    configureServer: (server) => void server.middlewares.use(redirect(server.config.base)),
    configurePreviewServer: (server) => void server.middlewares.use(redirect(server.config.base)),
  }
}

/**
 * Fills in `%SITE%` in the pages with the full address of the site, ending in a slash.
 * A link preview is made by another site, which needs the whole address of the picture to
 * fetch it. The build is told where the site lives by `SITE_ORIGIN` (see the workflow).
 * Without it, as on this machine, the address is left out and only the folder remains.
 */
function fullAddress(): Plugin {
  let base = '/'
  return {
    name: 'full-address',
    configResolved(config) {
      base = config.base
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replaceAll('%SITE%', `${(process.env.SITE_ORIGIN ?? '').replace(/\/$/, '')}${base}`),
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), editorAddress(), fullAddress()],
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      // The site is three pages: the landing page, the editor, and the page
      // a static host shows for an address that does not exist.
      input: ['index.html', 'editor/index.html', '404.html'],
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
