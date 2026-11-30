import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base relativa: la app funciona igual publicada en Vercel o como página suelta
export default defineConfig({ plugins: [react()], base: './' });
