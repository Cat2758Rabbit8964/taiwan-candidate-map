import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// 2026-11-28 起依法關閉:只建置 closed/ 的公告頁,原網站內容保留於原始碼但不發布。
// 要恢復時,把本檔還原成關閉前的版本。
const page = (name: string) => resolve(import.meta.dirname, 'closed', name)

export default defineConfig({
  base: '/taiwan-candidate-map/',
  root: 'closed',
  publicDir: false,
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: { input: { index: page('index.html'), map: page('map.html'), media: page('media.html'), notFound: page('404.html') } },
  },
})
