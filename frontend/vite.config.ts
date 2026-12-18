import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// /api 开头的请求全部转发到后端 3000 端口，前端代码里只写相对路径，不用关心 CORS
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})
