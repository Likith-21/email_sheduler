import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The dev server proxies API + queue dashboard to the backend so the session
// cookie is same-origin from the browser's point of view.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/email_sheduler/',
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/admin': 'http://localhost:4000',
    },
  },
});
