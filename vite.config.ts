import react from '@vitejs/plugin-react'
import type { Connect, Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * Sends /editor to /editor/ when the site is run from this machine. A static host
 * does this by itself for a folder that has an index.html; Vite's servers do not.
 */
function editorAddress(): Plugin {
  const redirect: Connect.NextHandleFunction = (request, response, next) => {
    const [path, query] = (request.url ?? '').split('?')
    if (path !== '/editor') return next()
    response.writeHead(302, { Location: query ? `/editor/?${query}` : '/editor/' })
    response.end()
  }
  return {
    name: 'editor-address',
    configureServer: (server) => void server.middlewares.use(redirect),
    configurePreviewServer: (server) => void server.middlewares.use(redirect),
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), editorAddress()],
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
