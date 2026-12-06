import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      // 404.html is the page a static host shows for an address that does not exist.
      input: ['index.html', '404.html'],
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
