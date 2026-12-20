import {defineConfig} from 'vite'

// Share the React runtime with the admin workspace. No editor code on guest pages.
const globals = {'react':'UfiWorkspace.React','react-dom':'UfiWorkspace.ReactDOM','react/jsx-runtime':'UfiWorkspace.jsxRuntime'}
export default defineConfig({
  define: {'process.env.NODE_ENV': JSON.stringify('production')},
  build: {
    outDir:'../backend/web/ui', emptyOutDir:false, target:'es2020', cssCodeSplit:false,
    lib:{entry:'designer.jsx',name:'UfiDesigner',formats:['iife'],fileName:()=> 'designer.js',cssFileName:'designer'},
    rollupOptions:{onwarn(w,warn){if(w.code!=='MODULE_LEVEL_DIRECTIVE')warn(w)},external:Object.keys(globals),output:{globals,inlineDynamicImports:true}},
  },
})
