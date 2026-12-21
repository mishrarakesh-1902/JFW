import mongoose from 'mongoose'
import { createHmac, randomBytes } from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import nodemailer from 'nodemailer'
import pino from 'pino'
import { User, RefreshSession } from './models.js'
mongoose.set('transactionAsyncLocalStorage', true)
export function atomic<T>(write: () => Promise<T>) {
  return process.env.MARKET_TRANSACTIONS === 'true'
    ? mongoose.connection.transaction(write)
    : write()
}
export const production = process.env.NODE_ENV === 'production'
export const origin = process.env.APP_ORIGIN ?? 'http://localhost:5173'
export const secret = process.env.AUTH_SECRET ?? ''
export const log = pino({
  redact: ['password', 'token', 'headers.cookie', 'headers.authorization'],
})
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export const fail = (status: number, message: string): never => {
  throw new HttpError(status, message)
}
export const ok = (
  res: Response,
  data: unknown = null,
  message = 'Success',
  status = 200,
) => res.status(status).json({ success: true, message, data })
export const token = () => randomBytes(32).toString('hex')
export const digest = (value: string) =>
  createHmac('sha256', secret).update(value).digest('hex')
export const sessionCookie = {
  httpOnly: true,
  secure: production,
  sameSite: 'lax' as const,
  path: '/',
}
export const verifiedEmail = (user: InstanceType<typeof User>) =>
  Boolean(user.verifiedAt) && (!production || user.role === 'ADMIN' || user.emailVerificationMethod === 'OTP_V2')

export const publicUser = (u: InstanceType<typeof User>) => ({
  id: u.id,
  firstName: u.firstName,
  lastName: u.lastName,
  email: u.email,
  phone: u.phone,
  role: u.role,
  verified: verifiedEmail(u),
  accountStatus: u.accountStatus,
  settings: u.settings,
})
export const access = (res: Response, user: string, sid: string) =>
  res.cookie(
    'access',
    jwt.sign({ sid }, secret, {
      subject: user,
      expiresIn: '10m',
      algorithm: 'HS256',
      audience: 'job-for-women',
    }),
    { ...sessionCookie, maxAge: 600000 },
  )
export async function session(res: Response, user: string, sessionVersion = 0) {
  const raw = token()
  const record = await RefreshSession.create({
    user,
    sessionVersion,
    digest: digest(raw),
    expiresAt: new Date(Date.now() + 30 * 86400000),
  })
  res.cookie('refresh', record.id + '.' + raw, {
    ...sessionCookie,
    path: '/api/v1/auth',
    maxAge: 30 * 86400000,
  })
  access(res, user, record.id)
}
export const clear = (res: Response) => {
  res.clearCookie('access', sessionCookie)
  res.clearCookie('refresh', { ...sessionCookie, path: '/api/v1/auth' })
}
export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  let claims: jwt.JwtPayload
  try {
    claims = jwt.verify(req.cookies.access ?? '', secret, {
      algorithms: ['HS256'],
      audience: 'job-for-women',
    }) as jwt.JwtPayload
  } catch {
    return next(new HttpError(401, 'Sign in to continue.'))
  }
  const [user, active] = await Promise.all([
    User.findById(claims.sub),
    RefreshSession.findOne({
      _id: claims.sid,
      user: claims.sub,
      expiresAt: { $gt: new Date() },
    }).select('sessionVersion'),
  ])
  if (!user || !active || (active.sessionVersion ?? 0) !== user.sessionVersion)
    return next(new HttpError(401, 'Your session expired.'))
  if (user.accountStatus !== 'ACTIVE')
    return next(new HttpError(403, 'This account is unavailable.'))
  res.locals.user = user
  res.locals.sid = claims.sid
  next()
}
export const current = (res: Response) =>
  res.locals.user as InstanceType<typeof User>
export const permit =
  (...roles: string[]) =>
  (_: Request, res: Response, next: NextFunction) => {
    const user = current(res)
    if (!verifiedEmail(user) || !roles.includes(user.role!))
      return next(
        new HttpError(403, 'This action is unavailable to your account.'),
      )
    next()
  }
export function smtpConfig() {
  const host = process.env.SMTP_HOST?.trim()
  const port = Number(process.env.SMTP_PORT)
  const user = process.env.SMTP_USER?.trim()
  const pass = process.env.SMTP_PASS?.replace(/\s/g, '')
  const name = process.env.EMAIL_FROM_NAME?.trim()
  if (!host || ![465, 587].includes(port) || !user || !pass || !name) return
  const sender = process.env.EMAIL_FROM_ADDRESS?.trim() || user
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(sender)) return
  return { host, port, user, pass, name, sender }
}

export async function mail(
  to: string,
  subject: string,
  body: string,
  deliveryKey?: string,
) {
  if (process.env.NODE_ENV === 'test' && !process.env.SMTP_HOST) return
  const config = smtpConfig()
  if (!config) return fail(503, 'Email delivery is unavailable. Try again later.')
  const { host, port, user, pass, name, sender } = config
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  })
  try {
    const receipt = await transport.sendMail({
      from: { name, address: sender },
      to,
      subject,
      text: body,
      replyTo: process.env.EMAIL_REPLY_TO || undefined,
      // Correlate outbox attempts. SMTP does not guarantee duplicate suppression.
      messageId: deliveryKey ? '<' + digest(deliveryKey) + '@' + sender.split('@').at(-1) + '>' : undefined,
    })
    if (receipt.accepted.length && !receipt.rejected.length) return
    log.warn('SMTP did not accept the recipient')
  } catch (error) {
    const smtpError = error as { code?: unknown; responseCode?: unknown }
    log.warn({
      code: typeof smtpError.code === 'string' && /^[A-Z0-9_]+$/.test(smtpError.code) ? smtpError.code : undefined,
      responseCode: typeof smtpError.responseCode === 'number' ? smtpError.responseCode : undefined,
    }, 'SMTP delivery failed')
  }
  return fail(502, 'Email delivery failed. Please try again.')
}
