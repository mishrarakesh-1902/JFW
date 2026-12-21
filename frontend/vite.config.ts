import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig({
  plugins: [react(), tailwind()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          framework: ['react', 'react-dom', 'react-router-dom'],
          validation: ['zod', 'react-hook-form', '@hookform/resolvers/zod'],
          motion: ['motion/react'],
        },
      },
    },
  },
  server: {
    proxy: { '/api': process.env.JFW_PROXY_TARGET ?? 'http://127.0.0.1:4000' },
  },
})
