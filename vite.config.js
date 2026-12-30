import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// En développement, sert les fonctions de api/ comme le ferait Vercel.
function vercelApiDev() {
  return {
    name: 'vercel-api-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const match = req.url && req.url.match(/^\/api\/([\w-]+)/)
        if (!match) return next()
        try {
          const mod = await server.ssrLoadModule(`/api/${match[1]}.js`)
          let raw = ''
          for await (const chunk of req) raw += chunk
          req.body = raw ? JSON.parse(raw) : {}
          // Comme sur Vercel : la réponse Node d'origine, avec status() et json() en plus
          // (write() reste disponible pour les réponses envoyées au fil de l'eau).
          res.status = (code) => { res.statusCode = code; return res }
          res.json = (data) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); return res }
          await mod.default(req, res)
        } catch (e) {
          if (res.headersSent) return res.end()
          res.statusCode = 500
          res.end(JSON.stringify({ error: e.message }))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Rend les variables (y compris non VITE_) disponibles aux fonctions api/ en local.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''))
  return {
    plugins: [react(), tailwindcss(), vercelApiDev()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        'html2canvas': 'html2canvas-pro',
      },
    },
  }
})
