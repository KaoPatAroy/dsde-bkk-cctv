import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Data is read in place from the current dashboard's public folder (read-only; no copy, no contract change).
export default defineConfig({
  base: './',
  publicDir: '../dashboard/public',
  plugins: [react()],
})
