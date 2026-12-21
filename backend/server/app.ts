import express from 'express'
import mongoose from 'mongoose'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import cors from 'cors'
import multer from 'multer'
import { z } from 'zod'
import { resolve } from 'node:path'
import { jobs } from './jobs.js'
import { applications } from './applications.js'
import { community } from './community.js'
import { Country, State, City } from 'country-state-city'
import { auth } from './auth.js'
import { portal } from './profile.js'
import { admin } from './admin.js'
import { HttpError, log, origin, production } from './core.js'
export const app = express()
app.disable('x-powered-by')
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1)
app.use(helmet(), cors({ origin, credentials: true }), cookieParser())
app.use(
  '/api',
  (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.get('origin') !== origin
    )
      return next(new HttpError(403, 'Request origin is invalid.'))
    next()
  },
  express.json({ limit: '160kb' }),
)
app.get(['/health', '/api/v1/health'], (_, res) =>
  res.json({ success: true, message: 'Available', data: null }),
)
app.get(['/ready', '/api/v1/ready'], async (_, res) => {
  let ready = false
  try {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db?.command({ ping: 1 }, { timeoutMS: 2000 })
      ready = true
    }
  } catch {
    // Readiness is reported without database details.
  }
  res.status(ready ? 200 : 503).json({ success: ready, message: ready ? 'Ready' : 'Unavailable', data: null })
})
app.get('/api/v1/locations', (req, res) => {
  const filter = z
    .object({
      country: z.string().length(2).optional(),
      state: z.string().max(12).optional(),
    })
    .parse(req.query)
  const countries = Country.getAllCountries().map((item) => ({
    name: item.name,
    code: item.isoCode,
  }))
  const states = filter.country
    ? State.getStatesOfCountry(filter.country).map((item) => ({
        name: item.name,
        code: item.isoCode,
      }))
    : []
  const cities = filter.country
    ? filter.state
      ? City.getCitiesOfState(filter.country, filter.state)
      : states.length
        ? []
        : City.getCitiesOfCountry(filter.country)
    : []
  res.set('Cache-Control', 'public, max-age=86400')
  res.json({
    success: true,
    message: 'Available',
    data: {
      countries,
      states,
      cities: [...new Set(cities?.map((item) => item.name))],
    },
  })
})
app.use('/api/v1/auth', auth)
app.use('/api/v1', jobs, applications, community)
app.use('/api/v1/job-seeker', portal('JOB_SEEKER'))
app.use('/api/v1/job-poster', portal('JOB_POSTER'))
app.use('/api/v1/admin', admin)
app.use('/api', (_, res) =>
  res.status(404).json({ success: false, message: 'Endpoint not found.' }),
)
if (production || process.env.SERVE_FRONTEND === 'true') {
  app.use(express.static(resolve('../frontend/dist')))
  app.get('/{*path}', (_, res) =>
    res.sendFile(resolve('../frontend/dist/index.html')),
  )
}
const errorHandler: express.ErrorRequestHandler = (error, _req, res, _next) => {
  if (res.headersSent) {
    _next(error)
    return
  }
  if (error instanceof z.ZodError) {
    res.status(400).json({
      success: false,
      message: error.issues[0]?.message ?? 'Check your input.',
      errors: error.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
      })),
    })
    return
  }
  const status =
    error instanceof HttpError
      ? error.status
      : error instanceof multer.MulterError
        ? error.code === 'LIMIT_FILE_SIZE'
          ? 413
          : 400
        : error.code === 11000
          ? 409
          : error.type === 'entity.too.large'
            ? 413
            : error.type === 'entity.parse.failed'
              ? 400
              : 500
  if (status === 500)
    log.error({ name: error.name, code: error.code }, 'Unhandled API error')
  const message =
    error instanceof HttpError
      ? error.message
      : status === 409
        ? 'An account with this email already exists.'
        : status === 413
          ? 'The upload or request exceeds the size limit.'
          : status === 400
            ? 'The request is invalid.'
            : 'Something went wrong. Please try again.'
  res.status(status).json({ success: false, message })
}
app.use(errorHandler)
