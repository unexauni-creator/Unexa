import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Libraries change far less often than our own code, so they go in their own files:
// after a deploy, returning visitors download only the small app file again.
function vendorChunk(id) {
  if (!id.includes('node_modules')) return undefined
  if (/node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|cookie|set-cookie-parser)[\\/]/.test(id)) return 'vendor-react'
  if (id.includes('@supabase')) return 'vendor-supabase'
  // framer-motion is used only on the landing page, so it stays in the landing page's own file
  return undefined
}

// Local development only: serves POST /api/chat with the same code as the Vercel function (api/chat.js).
// Uses GEMINI_API_KEY from .env.local (git-ignored), or else the agent's own key in agent/.env.
function assistantDevApi(env) {
  return {
    name: 'unexa-assistant-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/chat', async (req, res) => {
        let raw = ''
        for await (const chunk of req) raw += chunk
        process.env.GEMINI_API_KEY ??= env.GEMINI_API_KEY || loadEnv('development', 'agent', '').GEMINI_API_KEY
        const { default: handler } = await server.ssrLoadModule('/api/chat.js')
        const out = { statusCode: 200 }
        const shim = {
          status(code) { out.statusCode = code; return shim },
          json(body) { res.statusCode = out.statusCode; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) },
        }
        process.env.VITE_SUPABASE_URL ??= env.VITE_SUPABASE_URL
        process.env.VITE_SUPABASE_ANON_KEY ??= env.VITE_SUPABASE_ANON_KEY
        await handler({ method: req.method, headers: req.headers, body: raw }, shim)
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), assistantDevApi(loadEnv(mode, process.cwd(), ''))],
  build: {
    rollupOptions: {
      output: { manualChunks: vendorChunk },
    },
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
    }
  }
}))
