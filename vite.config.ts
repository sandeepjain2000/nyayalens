import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// GitHub Pages project site: https://<user>.github.io/nyayalens/
// The base path must match the repository name. Override with VITE_BASE for a different repo name or a local preview.
const base = process.env.VITE_BASE ?? '/nyayalens/'

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
})
