import { Router } from 'express'
import { createHmac, randomInt } from 'node:crypto'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { minPasswordLength } from '../../shared/fields.js'
import {
  User,
  JobSeekerProfile,
  RecruiterProfile,
  Organization,
  EmailVerificationChallenge,
  OtpSendBudget,
  PasswordResetToken,
  RefreshSession,
} from './models.js'
import {
  authenticate,
  atomic,
  clear,
  current,
  digest,
  fail,
  log,
  mail,
  ok,
  origin,
  HttpError,
  secret,
  publicUser,
  permit,
  session,
  token,
  verifiedEmail,
  production,
} from './core.js'
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254))
export const phone = z
  .string()
  .regex(/^(?:\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number.')
const referralSource = z.string().trim().max(120).optional()
export const password = z
  .string()
  .min(minPasswordLength)
  .max(72)
  .refine((v) => Buffer.byteLength(v) <= 72, 'Password exceeds 72 bytes.')
const name = z.string().trim().min(1).max(80)
const registration = z.object({
  firstName: name,
  lastName: name,
  email,
  phone,
  password,
  confirmPassword: z.string(),
  referralSource,
  accept: z.literal(true),
})
const reset = z.object({
  password,
  confirmPassword: z.string(),
  token: z.string().regex(/^[a-f0-9]{64}$/),
  email,
})
export const otpConfig = {
  ttl:
    z.coerce
      .number()
      .int()
      .min(1)
      .max(30)
      .parse(process.env.OTP_MINUTES ?? 10) * 60000,
  cooldown:
    z.coerce
      .number()
      .int()
      .min(1)
      .max(600)
      .parse(process.env.OTP_COOLDOWN_SECONDS ?? 60) * 1000,
  attempts: z.coerce
    .number()
    .int()
    .min(1)
    .max(5)
    .parse(process.env.OTP_MAX_ATTEMPTS ?? 5),
  sendLimit: z.coerce
    .number()
    .int()
    .min(1)
    .max(30)
    .parse(process.env.OTP_DAILY_LIMIT ?? 10),
}
export const otpDigest = (
  id: string,
  address: string,
  code: string,
  purpose = 'verify-email',
) =>
  createHmac('sha256', process.env.OTP_HMAC_SECRET || secret)
    .update(JSON.stringify([purpose, id, address, code]))
    .digest('hex')

async function reserveOtpSend(scope: string, now: Date) {
  const day = Math.floor(+now / 86400000)
  await OtpSendBudget.updateOne(
    {
      _id: digest(JSON.stringify([scope, day])),
      count: { $lt: otpConfig.sendLimit },
    },
    {
      $inc: { count: 1 },
      $setOnInsert: { expiresAt: new Date((day + 1) * 86400000) },
    },
    { upsert: true },
  ).catch((error) => {
    if (error.code === 11000)
      return fail(429, 'Daily code request limit reached. Try again tomorrow.')
    throw error
  })
}

const unverified = production
  ? { emailVerificationMethod: { $ne: 'OTP_V2' } }
  : { verifiedAt: null }

async function challenge(user: InstanceType<typeof User>) {
  const previous = await EmailVerificationChallenge.findById(user.id)
    .select('digest')
    .lean()
  let code: string
  let signature: string
  do {
    code = String(randomInt(0, 1000000)).padStart(6, '0')
    signature = otpDigest(user.id, user.email, code)
  } while (signature === previous?.digest)
  const now = new Date()
  const selector = { _id: user._id, digest: signature, sentAt: now }
  await EmailVerificationChallenge.updateOne(
    {
      _id: user._id,
      $or: [
        { sentAt: { $lte: new Date(+now - otpConfig.cooldown) } },
        { sentAt: { $exists: false } },
      ],
    },
    {
      $set: {
        user: user._id,
        digest: selector.digest,
        attempts: 0,
        sentAt: now,
        expiresAt: new Date(+now + otpConfig.ttl),
      },
    },
    { upsert: true },
  ).catch((error) => {
    if (error.code === 11000)
      return fail(429, 'Please wait before requesting another code.')
    throw error
  })
  try {
    await reserveOtpSend('account:' + user.id, now)
    await reserveOtpSend('email:' + user.email, now)
    await mail(
      user.email,
      'Verify your Jobs for Women email',
      `Your verification code is ${code}. It expires in ${otpConfig.ttl / 60000} minutes.`,
    )
  } catch (error) {
    await EmailVerificationChallenge.deleteOne(selector)
    throw error
  }
}
export const auth = Router()
auth.use(
  rateLimit({
    windowMs: 15 * 60000,
    limit: 100,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests. Try again later.' },
  }),
)
const identityLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 30,
  keyGenerator: (req) =>
    (typeof req.body?.email === 'string' ? req.body.email : '')
      .trim()
      .toLowerCase()
      .slice(0, 254),
  message: { success: false, message: 'Please wait before trying again.' },
})
const personalEmail =
  /@(gmail\.com|yahoo\.com|outlook\.com|hotmail\.com|icloud\.com)$/
const roles = {
  'job-seeker': 'JOB_SEEKER',
  'job-poster': 'JOB_POSTER',
} as const
for (const [path, role] of Object.entries(roles))
  auth.post('/register/' + path, identityLimit, async (req, res) => {
    const data = registration
      .extend({ company: name.optional(), designation: name.optional() })
      .parse(req.body)
    if (data.password !== data.confirmPassword)
      fail(400, 'Passwords must match.')
    if (role === 'JOB_POSTER' && (!data.company || !data.designation))
      fail(400, 'Company and designation are required.')
    const passwordHash = await bcrypt.hash(data.password, 12)
    const transactional = process.env.MARKET_TRANSACTIONS === 'true'
    const user = await atomic(async () => {
      const created = await User.create({
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        phone: data.phone.replace(/^\+91/, ''),
        referralSource: data.referralSource,
        role,
        passwordHash,
        termsAt: new Date(),
        termsVersion: '1',
        privacyVersion: '1',
        personalEmail: role === 'JOB_POSTER' && personalEmail.test(data.email),
      })
      try {
        if (role === 'JOB_SEEKER')
          await JobSeekerProfile.create({ user: created._id })
        else {
          const organization = await Organization.create({
            details: { displayName: data.company },
          })
          try {
            await RecruiterProfile.create({
              user: created._id,
              organization: organization._id,
              sections: {
                recruiter: { designation: data.designation },
                organization: { displayName: data.company },
              },
            })
          } catch (error) {
            if (!transactional)
              await Organization.deleteOne({ _id: organization._id })
            throw error
          }
        }
      } catch (error) {
        if (!transactional) await User.deleteOne({ _id: created._id })
        throw error
      }
      return created
    })
    await session(res, user.id)
    try {
      await challenge(user)
    } catch (error) {
      if (!(error instanceof HttpError)) throw error
      return ok(
        res,
        { ...publicUser(user), deliveryFailed: true },
        'Account created. ' + error.message,
        201,
      )
    }
    ok(
      res,
      { ...publicUser(user), resendAt: Date.now() + otpConfig.cooldown },
      'Check your email for a verification code.',
      201,
    )
  })
const dummy = bcrypt.hash('unused-placeholder-password', 12)
auth.post('/login', identityLimit, async (req, res) => {
  const data = z
    .object({
      email,
      password: password,
      role: z.enum(['JOB_SEEKER', 'JOB_POSTER', 'ADMIN']),
    })
    .parse(req.body)
  const user = await User.findOne({ email: data.email }).select(
    '+passwordHash',
  )
  const matches = await bcrypt.compare(
    data.password,
    user?.passwordHash ?? (await dummy),
  )
  if (!user || !matches) return fail(401, 'Email or password is incorrect.')
  if (user.accountStatus !== 'ACTIVE')
    return fail(
      403,
      user.accountStatus === 'SUSPENDED' && user.accountStatusReason
        ? 'Account suspended. ' + user.accountStatusReason
        : 'This account is unavailable.',
    )
  if (user.role !== data.role)
    return fail(403, 'Use the sign-in option for your account role.')
  await User.updateOne({ _id: user._id }, { $set: { lastLogin: new Date() } })
  await session(res, user.id, user.sessionVersion)
  ok(res, publicUser(user))
})
auth.get(
  '/me',
  (req, res, next) => {
    if (
      req.query.optional === 'true' &&
      !req.cookies.access &&
      !req.cookies.refresh
    )
      return ok(res, null)
    return authenticate(req, res, next)
  },
  async (_, res) => {
    const user = current(res)
    const account = publicUser(user)
    const challenge = !account.verified
      ? await EmailVerificationChallenge.findById(user.id)
          .select('sentAt')
          .lean()
      : null
    ok(res, {
      ...account,
      resendAt: challenge?.sentAt
        ? +challenge.sentAt + otpConfig.cooldown
        : undefined,
    })
  },
)
auth.post('/resend-otp', authenticate, async (_, res) => {
  const user = current(res)
  if (verifiedEmail(user)) fail(409, 'Your email is already verified.')
  await challenge(user)
  ok(
    res,
    { resendAfterSeconds: otpConfig.cooldown / 1000 },
    'A new code was sent.',
  )
})
auth.post('/verify-email', authenticate, async (req, res) => {
  const { code } = z
    .object({ code: z.string().regex(/^\d{6}$/) })
    .parse(req.body)
  const user = current(res)
  if (verifiedEmail(user)) return fail(409, 'Your email is already verified.')
  const verify = async (session?: mongoose.ClientSession) => {
    const active = {
      _id: user._id,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: otpConfig.attempts },
    }
    const expected = otpDigest(user.id, user.email, code)
    const consumed = await EmailVerificationChallenge.findOneAndDelete(
      { ...active, digest: expected },
      { session },
    )
    if (!consumed) {
      await EmailVerificationChallenge.updateOne(
        { ...active, digest: { $ne: expected } },
        { $inc: { attempts: 1 } },
        { session },
      )
      return null
    }
    return User.findOneAndUpdate(
      {
        _id: user._id,
        email: user.email,
        ...unverified,
        accountStatus: 'ACTIVE',
      },
      { $set: { verifiedAt: new Date(), emailVerificationMethod: 'OTP_V2' } },
      { new: true, session },
    )
  }
  const verified =
    process.env.MARKET_TRANSACTIONS === 'true'
      ? await mongoose.connection.transaction(verify)
      : await verify()
  if (!verified) {
    const active = await EmailVerificationChallenge.findById(user.id)
      .select('expiresAt attempts')
      .lean()
    if (!active)
      return fail(
        400,
        'There is no active verification code. Select Resend code to request one.',
      )
    if (+active.expiresAt <= Date.now())
      return fail(400, 'This code has expired. Request a new code.')
    if (active.attempts >= otpConfig.attempts)
      return fail(400, 'You have used all attempts. Request a new code.')
    return fail(400, 'The verification code is incorrect.')
  }
  if (!user.verifiedAt) {
    try {
      await mail(
        verified.email,
        'Your Jobs for Women account has been created',
        'Your email is verified and your Jobs for Women account has been created successfully. Sign in to complete your profile and submit it for admin review. We’ll email you separately when your profile is approved.',
      )
    } catch {
      log.warn('Account creation confirmation email could not be sent')
    }
  }
  ok(res, publicUser(verified), 'Email verified.')
})
auth.patch(
  '/verification-email',
  authenticate,
  identityLimit,
  async (req, res) => {
    const user = current(res)
    const data = z
      .object({ email, password: z.string().max(72) })
      .parse(req.body)
    if (verifiedEmail(user) || user.role === 'ADMIN')
      return fail(409, 'Email correction is available during verification.')
    const account = await User.findById(user.id).select('+passwordHash')
    if (
      !account ||
      !(await bcrypt.compare(data.password, account.passwordHash))
    )
      return fail(401, 'Password is incorrect.')
    if (data.email === user.email)
      return fail(400, 'Enter a different email address.')
    const updated = await atomic(async () => {
      const corrected = await User.findOneAndUpdate(
        {
          _id: user.id,
          email: user.email,
          ...unverified,
          accountStatus: 'ACTIVE',
        },
        {
          $set: {
            email: data.email,
            personalEmail:
              user.role === 'JOB_POSTER' && personalEmail.test(data.email),
          },
        },
        { new: true },
      )
      if (corrected)
        await EmailVerificationChallenge.updateOne(
          { _id: user.id },
          {
            $set: { attempts: otpConfig.attempts },
          },
        )
      return corrected
    }).catch((error) => {
      if (error.code === 11000)
        return fail(409, 'That address could not be used.')
      throw error
    })
    if (!updated) return fail(409, 'Sign in again to update the address.')
    ok(
      res,
      publicUser(updated),
      'Email updated. Request a code for your new address.',
    )
  },
)
const emailChangeAccess = [authenticate, permit('JOB_SEEKER', 'JOB_POSTER')]
const emailChangePurpose = 'change-email'
auth.post('/settings/email-change', ...emailChangeAccess, identityLimit, async (req, res) => {
  const user = current(res)
  const data = z.strictObject({
    email,
    password: z.string().min(1).max(72),
  }).parse(req.body)
  if (data.email === user.email)
    return fail(400, 'Enter a different email address.')
  const account = await User.findById(user.id).select('+passwordHash +pendingEmailChange')
  if (!account || !(await bcrypt.compare(data.password, account.passwordHash)))
    return fail(400, 'Current password is incorrect.')
  if (await User.exists({ email: data.email }))
    return fail(409, 'That address could not be used.')

  let code: string
  let signature: string
  do {
    code = String(randomInt(0, 1000000)).padStart(6, '0')
    signature = otpDigest(user.id, data.email, code, emailChangePurpose)
  } while (signature === account.pendingEmailChange?.digest)
  const now = new Date()
  const pendingEmailChange = {
    email: data.email,
    digest: signature,
    sessionVersion: user.sessionVersion,
    attempts: 0,
    sentAt: now,
    expiresAt: new Date(+now + otpConfig.ttl),
  }
  const saved = await User.updateOne(
    {
      _id: user.id,
      email: user.email,
      accountStatus: 'ACTIVE',
      sessionVersion: user.sessionVersion,
      $or: [
        { 'pendingEmailChange.sentAt': { $lte: new Date(+now - otpConfig.cooldown) } },
        { pendingEmailChange: { $exists: false } },
      ],
    },
    { $set: { pendingEmailChange } },
  )
  if (!saved.modifiedCount)
    return fail(429, 'Please wait before requesting another code.')
  try {
    await reserveOtpSend('account:' + user.id, now)
    await reserveOtpSend('email:' + data.email, now)
    await mail(
      data.email,
      'Verify your new Jobs for Women email',
      `Your verification code is ${code}. It expires in ${otpConfig.ttl / 60000} minutes.`,
    )
  } catch (error) {
    await User.updateOne(
      { _id: user.id, 'pendingEmailChange.digest': signature, 'pendingEmailChange.sentAt': now },
      { $unset: { pendingEmailChange: 1 } },
    )
    throw error
  }
  ok(res, { email: data.email }, 'Verification code sent.')
})
auth.post('/settings/email-change/verify', ...emailChangeAccess, async (req, res) => {
  const user = current(res)
  const data = z.strictObject({ email, code: z.string().regex(/^\d{6}$/) }).parse(req.body)
  const now = new Date()
  const active = {
    _id: user.id,
    email: user.email,
    accountStatus: 'ACTIVE',
    sessionVersion: user.sessionVersion,
    'pendingEmailChange.email': data.email,
    'pendingEmailChange.sessionVersion': user.sessionVersion,
    'pendingEmailChange.expiresAt': { $gt: now },
    'pendingEmailChange.attempts': { $lt: otpConfig.attempts },
  }
  const expected = otpDigest(user.id, data.email, data.code, emailChangePurpose)
  const updated = await User.findOneAndUpdate(
    { ...active, 'pendingEmailChange.digest': expected },
    {
      $set: {
        email: data.email,
        emailChangedAt: now,
        verifiedAt: now,
        emailVerificationMethod: 'OTP_V2',
        personalEmail: user.role === 'JOB_POSTER' && personalEmail.test(data.email),
      },
      $unset: { pendingEmailChange: 1 },
    },
    { new: true },
  ).catch((error) => {
    if (error.code === 11000) return fail(409, 'That address could not be used.')
    throw error
  })
  if (!updated) {
    const wrong = await User.updateOne(
      { ...active, 'pendingEmailChange.digest': { $ne: expected } },
      { $inc: { 'pendingEmailChange.attempts': 1 } },
    )
    return fail(400, wrong.modifiedCount
      ? 'The verification code is incorrect.'
      : 'There is no valid verification code. Request a new code.')
  }
  ok(res, publicUser(updated), 'Email address updated.')
})
auth.post('/forgot-password', identityLimit, async (req, res) => {
  const address = email.parse(req.body?.email)
  const user = await User.findOne({ email: address, accountStatus: 'ACTIVE' })
  if (user) {
    const raw = token()
    await PasswordResetToken.findOneAndUpdate(
      { _id: user._id },
      {
        $set: {
          user: user._id,
          email: address,
          digest: digest(raw),
          expiresAt: new Date(Date.now() + 30 * 60000),
        },
      },
      { upsert: true },
    )
    try {
      await mail(
        address,
        'Reset your Jobs for Women password',
        origin +
          '/reset-password?' +
          new URLSearchParams({ email: address, token: raw }),
      )
    } catch {
      /* Keep the response identical for all email addresses. */
    }
  }
  ok(
    res,
    null,
    'If the address is registered, a reset link will arrive shortly.',
  )
})
auth.post('/reset-password', identityLimit, async (req, res) => {
  const data = reset.parse(req.body)
  if (data.password !== data.confirmPassword) fail(400, 'Passwords must match.')
  const user = await User.findOne({
    email: data.email,
    accountStatus: 'ACTIVE',
  })
  if (!user) return fail(400, 'This reset link is invalid or expired.')
  const hash = await bcrypt.hash(data.password, 12)
  await atomic(async () => {
    const found = await PasswordResetToken.findOneAndDelete({
      _id: user._id,
      digest: digest(data.token),
      expiresAt: { $gt: new Date() },
      ...(user.emailChangedAt
        ? { email: data.email, updatedAt: { $gte: user.emailChangedAt } }
        : { $or: [{ email: data.email }, { email: { $exists: false } }] }),
    })
    if (!found) return fail(400, 'This reset link is invalid or expired.')
    const updated = await User.updateOne(
      { _id: user._id, email: data.email, sessionVersion: user.sessionVersion },
      { $set: { passwordHash: hash }, $inc: { sessionVersion: 1 } },
    )
    if (!updated.modifiedCount) return fail(400, 'This reset link is invalid or expired.')
    await RefreshSession.deleteMany({ user: user._id })
  })
  clear(res)
  ok(res, null, 'Password updated.')
})
function refreshParts(raw: unknown) {
  if (typeof raw !== 'string' || !/^[a-f0-9]{24}\.[a-f0-9]{64}$/.test(raw))
    return null
  const [id, value] = raw.split('.')
  return { _id: id, digest: digest(value) }
}
auth.post('/refresh', async (req, res) => {
  const selector = refreshParts(req.cookies.refresh)
  if (!selector) return fail(401, 'Sign in to continue.')
  const record = await RefreshSession.findOneAndDelete({
    ...selector,
    expiresAt: { $gt: new Date() },
  })
  if (!record) return fail(401, 'Your session expired.')
  const user = await User.findOne({ _id: record.user, accountStatus: 'ACTIVE' })
  if (!user) return fail(403, 'This account is unavailable.')
  if ((record.sessionVersion ?? 0) !== user.sessionVersion)
    return fail(401, 'Your session expired.')
  await session(
    res,
    user.id,
    record.sessionVersion ?? 0,
  )
  ok(res, publicUser(user))
})
auth.post('/logout', async (req, res) => {
  const selector = refreshParts(req.cookies.refresh)
  if (selector) await RefreshSession.deleteOne(selector)
  clear(res)
  ok(res)
})
auth.patch('/settings', authenticate, async (req, res) => {
  const user = current(res)
  if (!verifiedEmail(user)) fail(403, 'Verify your email first.')
  const data = z
    .object({
      profileVisibility: z.enum(['PRIVATE', 'EMPLOYERS']),
      resumeVisibility: z.enum(['PRIVATE', 'APPLICATION_ONLY']),
      emailNotifications: z.boolean().optional(),
      inAppJobAlerts: z.boolean().optional(),
    })
    .strict()
    .parse(req.body)
  user.settings = { ...user.settings, ...data }
  await user.save()
  ok(res, publicUser(user))
})
auth.post('/settings/:action', authenticate, async (req, res) => {
  const user = current(res)
  if (!verifiedEmail(user)) fail(403, 'Verify your email first.')
  switch (req.params.action) {
    case 'password': {
      const data = z
        .object({ currentPassword: z.string().max(256), password })
        .parse(req.body)
      const account = await User.findById(user.id).select('+passwordHash')
      if (
        !account ||
        !(await bcrypt.compare(data.currentPassword, account.passwordHash))
      )
        return fail(400, 'Current password is incorrect.')
      const changed = await User.updateOne(
        { _id: user.id, passwordHash: account.passwordHash },
        {
          $set: { passwordHash: await bcrypt.hash(data.password, 12) },
          $inc: { sessionVersion: 1 },
        },
      )
      if (!changed.modifiedCount)
        return fail(409, 'The password changed. Sign in again.')

      break
    }
    case 'deactivate':
      if (user.role === 'ADMIN')
        return fail(403, 'Administrator deactivation is unavailable.')
      await User.updateOne(
        { _id: user.id },
        { $set: { accountStatus: 'DEACTIVATED' }, $inc: { sessionVersion: 1 } },
      )
      break
    case 'logout-all':
      await User.updateOne({ _id: user.id }, { $inc: { sessionVersion: 1 } })
      break
    default:
      return fail(404, 'Action not found.')
  }
  await RefreshSession.deleteMany({ user: user._id })
  clear(res)
  ok(res)
})
