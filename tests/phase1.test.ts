import { resumePdf } from '../tests/resume.js'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import mongoose from 'mongoose'
import request from 'supertest'
import bcrypt from 'bcryptjs'
import nodemailer from 'nodemailer'
import { sectionSchema, seeker } from '../shared/fields.js'
process.env.NODE_ENV = 'test'
process.env.AUTH_SECRET = 'integration-test-only-secret-not-for-production'
process.env.OTP_COOLDOWN_SECONDS = '60'
const testUploads = mkdtempSync(join(tmpdir(), 'jfw-uploads-'))
process.env.LOCAL_UPLOAD_DIR = testUploads
const { app } = await import('../backend/server/app.js')
const { digest, origin, smtpConfig } = await import('../backend/server/core.js')
const { otpDigest, password } = await import('../backend/server/auth.js')
const { detect } = await import('../backend/server/assets.js')
const { profiles } = await import('../backend/server/profile.js')
const { User, EmailVerificationChallenge, PasswordResetToken, AuditLog } =
  await import('../backend/server/models.js')
const db = 'jfw_test_' + randomUUID().replaceAll('-', '')
const uri = process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017'
before(async () => {
  await mongoose.connect(uri, { dbName: db, serverSelectionTimeoutMS: 5000 })
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
})
after(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  }
  for (const filename of readdirSync(testUploads))
    unlinkSync(join(testUploads, filename))
  rmdirSync(testUploads)
})
const agent = () => request.agent(app)
const originHeader = (req: request.Test) => req.set('Origin', origin)
const base = '/api/v1'
const secret = 'test42'
const userData = (email: string) => ({
  firstName: 'Jane',
  lastName: 'Doe',
  email,
  phone: '+919876543210',
  password: secret,
  confirmPassword: secret,
  accept: true,
})
const verify = async (client: ReturnType<typeof agent>, address: string) => {
  const user = await User.findOne({ email: address }).orFail()
  await EmailVerificationChallenge.updateOne(
    { _id: user._id },
    {
      $set: {
        digest: otpDigest(user.id, user.email, '123456'),
        attempts: 0,
        expiresAt: new Date(Date.now() + 60000),
      },
    },
  )
  await originHeader(client.post(base + '/auth/verify-email'))
    .send({ code: '123456' })
    .expect(200)
  return user
}
test('passwords require at least six characters and at most 72 bytes', () => {
  assert.equal(password.safeParse('abcde').success, false)
  assert.equal(password.safeParse('abcdef').success, true)
  assert.equal(password.safeParse('é'.repeat(36)).success, true)
  assert.equal(password.safeParse('é'.repeat(36) + 'a').success, false)
})
test('validates private upload signatures and candidate profile fields', () => {
  assert.equal(detect(Buffer.from('%PDF-1.4'), 'resume'), 'application/pdf')
  assert.equal(detect(Buffer.from('spoofed'), 'resume'), undefined)
  assert.equal(
    sectionSchema(seeker[0].fields).safeParse({ status: 'APPROVED' }).success,
    false,
  )
})
test('candidate lifecycle exercises persistence, role checks, drafts, private uploads and review decisions', async () => {
  const client = agent(),
    admin = agent(),
    other = agent()
  const address = 'candidate@example.com'
  const result = await originHeader(
    client.post(base + '/auth/register/job-seeker'),
  )
    .send(userData(address))
    .expect(201)
  assert.equal(result.body.data.role, 'JOB_SEEKER')
  await originHeader(other.post(base + '/auth/register/job-seeker'))
    .send(userData(' CANDIDATE@example.com '))
    .expect(409)
  await client.get(base + '/job-seeker/profile').expect(403)
  const account = await verify(client, address)
  await client.get(base + '/job-poster/profile').expect(403)
  await client.get(base + '/admin/dashboard').expect(403)
  await client.get(base + '/job-seeker/dashboard').expect(403)
  const path = base + '/job-seeker'
  const draft = {
    name: 'Jane Doe',
    phone: '+919876543210',
    state: 'Maharashtra',
    city: 'Mumbai',
    skills: ['Accounting'],
    qualification: 'Diploma',
    languages: ['English'],
  }
  const patches = { personal: draft }
  for (const [key, value] of Object.entries(patches))
    await originHeader(client.patch(path + '/profile/' + key))
      .send(value)
      .expect(200)
  assert.deepEqual(
    (await client.get(path + '/onboarding').expect(200)).body.data.sections
      .personal,
    draft,
  )
  await originHeader(client.post(path + '/profile/submit')).expect(422)
  await originHeader(client.post(path + '/resume'))
    .attach('file', Buffer.from('spoof'), 'resume.pdf')
    .expect(415)
  await originHeader(client.post(path + '/resume'))
    .attach('file', Buffer.from('%PDF-1.4\n%%EOF'), 'fake.pdf')
    .expect(415)
  await originHeader(client.post(path + '/photo'))
    .attach('file', await resumePdf(), 'photo.pdf')
    .expect(404)
  const file = await originHeader(client.post(path + '/resume'))
    .attach('file', await resumePdf(), 'resume.pdf')
    .expect(201)
  await client
    .get(path + '/resume')
    .expect(200)
    .expect('Content-Disposition', /attachment/)
  await other.get(path + '/resume').expect(401)
  await originHeader(client.post(path + '/profile/submit')).expect(200)
  await originHeader(client.patch(path + '/profile/personal'))
    .send(draft)
    .expect(409)
  await User.create({
    email: 'admin@example.com',
    firstName: 'Admin',
    lastName: 'Reviewer',
    role: 'ADMIN',
    verifiedAt: new Date(),
    passwordHash: await bcrypt.hash(secret, 4),
  })
  await originHeader(admin.post(base + '/auth/login'))
    .send({ email: 'admin@example.com', password: secret, role: 'ADMIN' })
    .expect(200)
  const adminPath = base + '/admin/users/' + account.id
  await client.get(adminPath + '/assets/' + file.body.data.id).expect(403)
  await admin.get(adminPath + '/assets/' + file.body.data.id).expect(200)
  const initial = (await admin.get(adminPath).expect(200)).body.data.profile
    .updatedAt
  await originHeader(admin.post(adminPath + '/request-changes'))
    .send({ reason: 'Confirm credentials', revision: initial })
    .expect(200)
  await originHeader(client.post(path + '/profile/submit')).expect(200)
  await originHeader(admin.post(adminPath + '/approve'))
    .send({ revision: initial })
    .expect(409)
  const revision = (await admin.get(adminPath).expect(200)).body.data.profile
    .updatedAt
  await originHeader(admin.post(adminPath + '/approve'))
    .send({ revision })
    .expect(200)
  await client.get(path + '/dashboard').expect(200)
  await originHeader(admin.post(adminPath + '/reject'))
    .send({ reason: 'Incorrect transition' })
    .expect(409)
  await originHeader(admin.post(adminPath + '/suspend'))
    .send({ reason: 'Account review' })
    .expect(200)
  await client.get(path + '/profile').expect(401)
  await originHeader(admin.post(adminPath + '/reactivate'))
    .send({})
    .expect(200)
  assert.equal(await AuditLog.countDocuments({ target: account.id }), 4)
  assert.equal(
    (await admin.get(base + '/admin/dashboard').expect(200)).body.data.approved,
    1,
  )
})
test('recruiter registration, OTP expiration and attempt budget, refresh and reset', async () => {
  const client = agent()
  const address = 'recruiter@gmail.com'
  await originHeader(client.post(base + '/auth/register/job-poster'))
    .send({
      ...userData(address),
      company: 'Company',
      designation: 'Recruiter',
      role: 'ADMIN',
    })
    .expect(201)
  const user = await User.findOne({ email: address }).orFail()
  assert.equal(user.role, 'JOB_POSTER')
  assert.equal(user.personalEmail, true)
  await originHeader(client.post(base + '/auth/resend-otp')).expect(429)
  await EmailVerificationChallenge.updateOne(
    { _id: user._id },
    {
      $set: {
        digest: otpDigest(user.id, user.email, '123456'),
        expiresAt: new Date(Date.now() - 1),
      },
    },
  )
  await originHeader(client.post(base + '/auth/verify-email'))
    .send({ code: '123456' })
    .expect(400)
  await EmailVerificationChallenge.updateOne(
    { _id: user._id },
    {
      $set: {
        digest: otpDigest(user.id, user.email, '123456'),
        expiresAt: new Date(Date.now() + 60000),
      },
      $setOnInsert: { user: user._id },
    },
    { upsert: true },
  )
  for (let count = 0; count < 5; count++)
    await originHeader(client.post(base + '/auth/verify-email'))
      .send({ code: '999999' })
      .expect(400)
  await originHeader(client.post(base + '/auth/verify-email'))
    .send({ code: '123456' })
    .expect(400)
  await verify(client, address)
  await client.get(base + '/job-poster/organization').expect(200)
  const poster = base + '/job-poster'
  const sections = {
    recruiter: { name: 'Jane Doe', designation: 'Recruiter', contact: 'Email' },
    organization: {
      displayName: 'Company',
      industry: 'Finance',
    },
  }
  await originHeader(client.post(poster + '/profile/submit')).expect(422)
  for (const [key, value] of Object.entries(sections))
    await originHeader(client.patch(poster + '/profile/' + key))
      .send(value)
      .expect(200)
  await originHeader(client.post(poster + '/profile/submit')).expect(422)
  const organization = await originHeader(client.patch(poster + '/profile/organization'))
    .send({ ...sections.organization, website: 'https://www.linkedin.com/company/example/' })
    .expect(200)
  assert.equal(organization.body.data.sections.organization.website, 'https://www.linkedin.com/company/example/')
  await originHeader(client.post(poster + '/verification-documents'))
    .attach('file', await resumePdf(), 'verification.pdf')
    .expect(404)
  await originHeader(client.post(poster + '/profile/submit')).expect(200)
  const admin = agent()
  await originHeader(admin.post(base + '/auth/login'))
    .send({ email: 'admin@example.com', password: secret, role: 'ADMIN' })
    .expect(200)
  const revision = (
    await admin.get(base + '/admin/users/' + user.id).expect(200)
  ).body.data.profile.updatedAt
  await originHeader(admin.post(base + '/admin/users/' + user.id + '/reject'))
    .send({ reason: 'Insufficient verification.', revision })
    .expect(200)
  await client.get(poster + '/dashboard').expect(403)
  await originHeader(client.post(base + '/auth/refresh')).expect(200)
  await client.get(base + '/auth/me').expect(200)
  await client.post(base + '/auth/logout').expect(403)
  await originHeader(client.post(base + '/auth/logout')).expect(200)
  await client.get(base + '/auth/me').expect(401)
  await originHeader(client.post(base + '/auth/forgot-password'))
    .send({ email: address })
    .expect(200)
  const reset = 'a'.repeat(64)
  await PasswordResetToken.updateOne(
    { _id: user._id },
    { $set: { digest: digest(reset) } },
  )
  await originHeader(client.post(base + '/auth/reset-password'))
    .send({
      email: address,
      token: reset,
      password: 'another-password-1234',
      confirmPassword: 'another-password-1234',
    })
    .expect(200)
  await originHeader(client.post(base + '/auth/login'))
    .send({ email: address, role: 'JOB_POSTER', password: secret })
    .expect(401)
  await originHeader(client.post(base + '/auth/login'))
    .send({
      email: address,
      role: 'JOB_POSTER',
      password: 'another-password-1234',
    })
    .expect(200)
})
test('users cannot approve their own pending profiles', async () => {
  for (const [slug, role] of [
    ['job-seeker', 'JOB_SEEKER'],
    ['job-poster', 'JOB_POSTER'],
  ]) {
    const client = agent()
    const address = `approval-${slug}@example.com`
    await originHeader(client.post(base + '/auth/register/' + slug))
      .send({
        ...userData(address),
        company: 'Test Company',
        designation: 'Recruiter',
      })
      .expect(201)
    const user = await verify(client, address)
    const path = base + '/' + slug
    await profiles(role).updateOne(
      { user: user.id },
      { status: 'PENDING_REVIEW' },
    )
    await originHeader(
      client.post(path + '/profile/approve-for-testing'),
    ).expect(404)
    await client.get(path + '/dashboard').expect(403)
  }
})

const smtpKeys = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'EMAIL_FROM_NAME',
] as const
function configureTestSmtp(port: number) {
  const values = [
    'smtp.gmail.com',
    String(port),
    'sender@example.com',
    'fixture password',
    'Jobs for Women',
  ]
  smtpKeys.forEach((key, i) => {
    process.env[key] = values[i]
  })
  assert.equal(smtpConfig()?.port, port)
}
function clearTestSmtp() {
  delete process.env.EMAIL_FROM_ADDRESS
  for (const key of smtpKeys) delete process.env[key]
}

test('email delivery failure leaves the account unverified and correction requires a password', async (context) => {
  const client = agent()
  const address = 'delivery-failure@example.com'
  configureTestSmtp(465)
  const smtp = context.mock.method(
    nodemailer,
    'createTransport',
    (options: unknown) => {
      assert.equal((options as { secure: boolean }).secure, true)
      return {
        sendMail: async () => {
          throw Object.assign(new Error('private test response'), {
            code: 'EAUTH',
            responseCode: 535,
          })
        },
      }
    },
  )
  try {
    const anonymous = await client
      .get(base + '/auth/me?optional=true')
      .expect(200)
    assert.equal(anonymous.body.data, null)
    const result = await originHeader(
      client.post(base + '/auth/register/job-seeker'),
    )
      .send(userData(address))
      .expect(201)
    assert.equal(result.body.data.deliveryFailed, true)
    assert.equal(result.body.data.verified, false)
    assert.match(result.body.message, /Email delivery failed/)
    assert.equal(smtp.mock.callCount(), 1)
    assert.doesNotMatch(result.body.message, /private test response/)
    await originHeader(client.post(base + '/auth/resend-otp')).expect(502)
    const verification = await originHeader(
      client.post(base + '/auth/verify-email'),
    )
      .send({ code: '123456' })
      .expect(400)
    assert.match(verification.body.message, /no active verification code/)
    const account = await User.findOne({ email: address }).orFail()
    assert.equal(
      await EmailVerificationChallenge.exists({ user: account.id }),
      null,
    )
    await originHeader(client.patch(base + '/auth/verification-email'))
      .send({ email: 'corrected@example.com', password: 'incorrect-password' })
      .expect(401)
    await originHeader(client.patch(base + '/auth/verification-email'))
      .send({ email: 'corrected@example.com', password: secret })
      .expect(200)
    assert.equal(
      await User.countDocuments({
        _id: account.id,
        email: 'corrected@example.com',
      }),
      1,
    )
  } finally {
    clearTestSmtp()
  }
})

test('administrator password login, refresh and protected routes', async () => {
  const address = 'password-admin@example.com'
  await User.create({
    email: address,
    firstName: 'Test',
    lastName: 'Admin',
    role: 'ADMIN',
    verifiedAt: new Date(),
    passwordHash: await bcrypt.hash(secret, 12),
  })
  const client = agent()
  const credentials = { email: address, password: secret, role: 'ADMIN' }
  await originHeader(client.post(base + '/auth/login'))
    .send({ ...credentials, password: secret + 'wrong' })
    .expect(401)
  await originHeader(client.post(base + '/auth/login'))
    .send(credentials)
    .expect(200)
  await originHeader(client.post(base + '/auth/refresh')).expect(200)
  await client.get(base + '/admin/analytics?days=7').expect(200)
  await client.get(base + '/admin/organizations').expect(200)
  await client.get(base + '/notifications/unread-count').expect(200)
  await originHeader(client.patch(base + '/admin/settings'))
    .send({ requireJobModeration: false })
    .expect(409)
  assert.equal(
    (await client.get(base + '/admin/settings').expect(200)).body.data
      .requireJobModeration,
    true,
  )
})

test('a real generated challenge sent through SMTP replaces the previous challenge and is single use', async (context) => {
  const client = agent()
  const address = 'otp-rotation@example.com'
  const issued: string[] = []
  const confirmations: string[] = []
  configureTestSmtp(587)
  process.env.SMTP_USER = 'SES_TEST_LOGIN'
  process.env.EMAIL_FROM_ADDRESS = 'support@jobsforwomen.info'
  context.mock.method(nodemailer, 'createTransport', (options: unknown) => {
    const config = options as {
      secure: boolean
      requireTLS: boolean
      auth: { user: string; pass: string }
    }
    assert.equal(config.secure, false)
    assert.equal(config.requireTLS, true)
    assert.deepEqual(config.auth, {
      user: 'SES_TEST_LOGIN',
      pass: 'fixturepassword',
    })
    return {
      sendMail: async (payload: {
        from: unknown
        to: string
        subject: string
        text: string
      }) => {
        assert.deepEqual(payload.from, {
          name: 'Jobs for Women',
          address: 'support@jobsforwomen.info',
        })
        assert.equal(payload.to, address)
        if (payload.subject === 'Your Jobs for Women account has been created') {
          confirmations.push(payload.text)
          return { accepted: [address], rejected: [] }
        }
        assert.equal(payload.subject, 'Verify your Jobs for Women email')
        const code = /is (\d{6})\./.exec(payload.text)?.[1]
        assert.ok(code)
        issued.push(code)
        return { accepted: [address], rejected: [] }
      },
    }
  })
  try {
    await originHeader(client.post(base + '/auth/register/job-seeker'))
      .send(userData(address))
      .expect(201)
    assert.equal(issued.length, 1)
    const account = await User.findOne({ email: address }).orFail()
    await EmailVerificationChallenge.updateOne(
      { user: account.id },
      {
        $set: { sentAt: new Date(Date.now() - 61_000) },
      },
    )
    await originHeader(client.post(base + '/auth/resend-otp')).expect(200)
    assert.equal(issued.length, 2)
    assert.notEqual(issued[0], issued[1])
    assert.equal(
      (await EmailVerificationChallenge.findById(account.id).orFail()).digest,
      otpDigest(account.id, address, issued[1]),
    )
    await originHeader(client.post(base + '/auth/verify-email'))
      .send({ code: issued[0] })
      .expect(400)
    assert.equal(confirmations.length, 0)
    await originHeader(client.post(base + '/auth/verify-email'))
      .send({ code: issued[1] })
      .expect(200)
    await originHeader(client.post(base + '/auth/verify-email'))
      .send({ code: issued[1] })
      .expect(409)
    assert.equal(confirmations.length, 1)
    assert.match(confirmations[0], /account has been created successfully/)
  } finally {
    clearTestSmtp()
  }
})

test('job seekers and job posters can change email only after verifying the new address', async (context) => {
  const issued = new Map<string, string>()
  const passwordHash = await bcrypt.hash(secret, 4)
  const endpoint = base + '/auth/settings/email-change'
  configureTestSmtp(587)
  context.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async ({ to, text }: { to: string; text: string }) => {
      const code = /is (\d{6})\./.exec(text)?.[1]
      assert.ok(code)
      issued.set(to, code)
      return { accepted: [to], rejected: [] }
    },
  }))
  try {
    for (const role of ['JOB_SEEKER', 'JOB_POSTER'] as const) {
      const client = agent()
      const oldEmail = role.toLowerCase() + '-old@example.com'
      const email = role.toLowerCase() + '-new@example.com'
      const account = await User.create({
        firstName: 'Email', lastName: 'Test', email: oldEmail, role, passwordHash,
        verifiedAt: new Date(), emailVerificationMethod: 'OTP_V2',
      })
      const login = (address: string) => originHeader(client.post(base + '/auth/login'))
        .send({ email: address, role, password: secret })
      const start = (password: string, address = email) =>
        originHeader(client.post(endpoint)).send({ email: address, password })
      const confirm = (code: string) =>
        originHeader(client.post(endpoint + '/verify')).send({ email, code })
      await login(oldEmail).expect(200)
      await start('wrong password').expect(400)
      await start(secret, oldEmail).expect(400)
      assert.equal(issued.size, role === 'JOB_SEEKER' ? 0 : 1)
      await start(secret).expect(200)
      const code = issued.get(email)
      assert.ok(code)
      assert.equal((await client.get(base + '/auth/me').expect(200)).body.data.email, oldEmail)
      await start(secret).expect(429)
      await confirm(code === '000000' ? '000001' : '000000').expect(400)
      await originHeader(client.post(base + '/auth/refresh')).expect(200)
      const result = await confirm(code).expect(200)
      assert.equal(result.body.data.email, email)
      assert.equal(result.body.data.verified, true)
      assert.equal((await User.findById(account.id).orFail()).email, email)
      await confirm(code).expect(400)
      await login(oldEmail).expect(401)
      await login(email).expect(200)
    }
  } finally {
    clearTestSmtp()
  }
})
