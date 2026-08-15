import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // 忽略隐藏目录（如编辑器/工具产生的临时目录），避免文件监视器崩溃
    watch: { ignored: ['**/.*', '**/.*/**'] },
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 4000,
  },
});
