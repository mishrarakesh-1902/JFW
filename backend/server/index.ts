import { checkStorage } from './assets.js'
import mongoose from 'mongoose'
import { app } from './app.js'
import { log, origin, production, secret, smtpConfig } from './core.js'
import { runMarketplaceMaintenance } from './market-worker.js'
if (secret.length < 32 || !process.env.MONGODB_URI)
  throw new Error(
    'Set MONGODB_URI and an AUTH_SECRET of at least 32 characters.',
  )
if (
  production &&
  (!origin.startsWith('https://') ||
    !smtpConfig() ||
    (process.env.OTP_HMAC_SECRET?.length ?? 0) < 32 ||
    process.env.OTP_HMAC_SECRET === secret)
)
  throw new Error('Production requires HTTPS, SMTP configuration, a separate 32-character OTP_HMAC_SECRET, mounted resume storage.')
if (production && process.env.MARKET_TRANSACTIONS !== 'true')
  throw new Error(
    'Production marketplace writes require MARKET_TRANSACTIONS=true and a MongoDB replica set.',
  )
await checkStorage()
await mongoose.connect(process.env.MONGODB_URI)
if (
  production &&
  !(await mongoose.connection.db!.admin().command({ hello: 1 })).setName
)
  throw new Error(
    'A MongoDB replica set is required for production marketplace writes.',
  )
await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
const server = app.listen(Number(process.env.PORT ?? 4000), () =>
  log.info({ port: Number(process.env.PORT ?? 4000) }, 'API ready'),
)
const stopMarketplace = runMarketplaceMaintenance()
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    stopMarketplace()
    server.close(() => void mongoose.disconnect())
  })
