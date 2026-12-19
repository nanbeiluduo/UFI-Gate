import {defineConfig} from 'vite'
import tailwind from '@tailwindcss/vite'

export default defineConfig({
  plugins: [tailwind()],
  define: {'process.env.NODE_ENV': JSON.stringify('production')},
  build: {
    outDir: '../backend/web/ui', emptyOutDir: true,
    target: 'es2020', cssCodeSplit: false, minify: 'esbuild',
    lib: {entry: 'workspace.tsx', name:'UfiWorkspace', formats:['iife'], fileName:()=> 'workspace.js', cssFileName:'workspace'},
    rollupOptions:{onwarn(w,warn){if(w.code!=='MODULE_LEVEL_DIRECTIVE')warn(w)},output:{inlineDynamicImports:true}},
  },
})
