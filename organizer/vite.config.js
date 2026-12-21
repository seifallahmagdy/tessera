import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Served under /organizer/ so the API server can host both apps from one origin in production.
// A separate site (the Cloudflare Pages project) builds with VITE_BASE_PATH=/ to serve it from the root.
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/organizer/',
  plugins: [react(), tailwindcss()],
  resolve: { dedupe: ['react', 'react-dom', 'react-router'] },
  server: {
    port: 5174,
    strictPort: true,
    proxy: { '/api': 'http://localhost:4000', '/uploads': 'http://localhost:4000' },
  },
});
