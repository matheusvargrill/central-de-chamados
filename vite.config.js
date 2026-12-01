import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// O ExcelJS (relatório) fica num arquivo separado, baixado só quando alguém exporta
export default defineConfig({ plugins: [react()], build: { chunkSizeWarningLimit: 1000 } })
