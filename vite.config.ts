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

// The pages a search engine should know of, as paths under the site's folder. The page for an
// address that does not exist is left out.
const PAGES = ['', 'editor/']

/**
 * Fills in `%SITE%` in the pages with the full address of the site, ending in a slash.
 * A link preview is made by another site, which needs the whole address of the picture to
 * fetch it. The build is told where the site lives by `SITE_ORIGIN` (see the workflow).
 * Without it, as on this machine, the address is left out and only the folder remains.
 *
 * With an address, the build also writes the two files a search engine looks for: `sitemap.xml`,
 * the list of pages, and `robots.txt`, which says where that list is.
 */
function fullAddress(): Plugin {
  const origin = (process.env.SITE_ORIGIN ?? '').replace(/\/$/, '')
  let base = '/'
  return {
    name: 'full-address',
    configResolved(config) {
      base = config.base
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replaceAll('%SITE%', `${origin}${base}`),
    },
    generateBundle() {
      if (!origin) return
      const site = `${origin}${base}`
      const pages = PAGES.map((page) => `  <url><loc>${site}${page}</loc></url>`).join('\n')
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages}\n</urlset>\n`,
      })
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\n\nSitemap: ${site}sitemap.xml\n`,
      })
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
