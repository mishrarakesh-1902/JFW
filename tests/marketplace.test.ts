import { resumePdf } from '../tests/resume.js'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { postingInput, type JobInput } from '../shared/marketplace.js'
process.env.NODE_ENV = 'test'
process.env.AUTH_SECRET = 'marketplace-test-only-long-secret'
const uploads = await mkdtemp(join(tmpdir(), 'jfw-market-'))
process.env.LOCAL_UPLOAD_DIR = uploads
const { app } = await import('../backend/server/app.js')
const { origin } = await import('../backend/server/core.js')
const {
  User,
  Organization,
  RecruiterProfile,
  JobSeekerProfile,
  Notification,
  UploadedAsset,
} = await import('../backend/server/models.js')
const { Job, JobApplication, EmailDelivery } = await import(
  '../backend/server/market-models.js'
)
const { deliverMarketEmail, queueJobAlerts } = await import(
  '../backend/server/market-service.js'
)
const { removeAsset } = await import('../backend/server/assets.js')
const pass = 'marketplace-test-password'
const base = '/api/v1'
const client = () => request.agent(app)
const write = (req: request.Test) => req.set('Origin', origin)
const pdf = await resumePdf()
before(async () => {
  await mongoose.connect(
    process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017',
    {
      dbName: 'jfw_market_' + randomUUID().replaceAll('-', ''),
      serverSelectionTimeoutMS: 5000,
    },
  )
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
})
after(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  }
  for (const file of await readdir(uploads)) await unlink(join(uploads, file))
  await rmdir(uploads)
})
async function account(
  role: 'ADMIN' | 'JOB_SEEKER' | 'JOB_POSTER',
  nickname: string,
) {
  const agent = client()
  const email = nickname.toLowerCase() + '@example.com'
  const user = await User.create({
    firstName: nickname,
    lastName: 'Test',
    email,
    phone: '+919000000123',
    role,
    verifiedAt: new Date(),
    passwordHash: await bcrypt.hash(pass, 4),
  })
  if (role === 'JOB_POSTER') {
    const organization = await Organization.create({
      details: { displayName: nickname + ' Studio' },
      status: 'APPROVED',
    })
    await RecruiterProfile.create({
      user: user.id,
      organization: organization.id,
      status: 'APPROVED',
    })
  } else if (role === 'JOB_SEEKER') {
    await JobSeekerProfile.create({
      user: user.id,
      status: 'APPROVED',
      sections: {
        personal: {
          city: 'Pune',
          country: 'India',
          headline: 'Software engineer',
        },
        skills: { technical: ['TypeScript'] },
        career: { years: 2, careerStatus: 'Experienced Professional' },
        preferences: { mode: 'Remote' },
      },
    })
  }
  await write(agent.post(base + '/auth/login'))
    .send({ role, email, password: pass })
    .expect(200)
  return { agent, id: user.id }
}
const job: JobInput = {
  title: 'TypeScript Engineer',
  category: 'Software Development',
  industry: 'Technology',
  department: 'Engineering',
  description: 'Develop and maintain accessible recruitment software.',
  responsibilities: ['Build features'],
  qualifications: ['Programming experience'],
  skills: ['TypeScript'],
  preferredSkills: ['React'],
  benefits: ['Remote work'],
  minExperience: 0,
  maxExperience: 3,
  level: 'Junior',
  employment: 'Full-time',
  mode: 'Remote',
  country: 'India',
  state: 'Maharashtra',
  city: 'Pune',
  vacancies: 1,
  salaryVisible: true,
  salaryMin: 50000,
  salaryMax: 70000,
  currency: 'INR',
  salaryPeriod: 'Monthly',
  deadline: new Date(Date.now() + 86400000).toISOString(),
  questions: [
    {
      prompt: 'Can you work remotely?',
      type: 'yes-no',
      required: true,
      options: [],
    },
  ],
  coverRequired: false,
  returnToWork: true,
  flexible: true,
  careerBreak: true,
}

test('moderation gates publication and closing a job races safely against submission', async () => {
  const recruiter = (await account('JOB_POSTER', 'ModerationEmployer')).agent
  const candidate = (await account('JOB_SEEKER', 'ClosureCandidate')).agent
  const admin = (await account('ADMIN', 'ModerationAdmin')).agent
  const fields = Object.fromEntries(
    Object.keys(postingInput.shape).map((key) => [
      key,
      job[key as keyof JobInput],
    ]),
  )
  const pastDeadline = new Date(0).toISOString()
  await write(recruiter.post(base + '/recruiter/jobs'))
    .send({ ...fields, deadline: pastDeadline })
    .expect(422)
  const draft = await write(recruiter.post(base + '/recruiter/jobs'))
    .send({ ...fields, title: 'Marketplace Closure Tester' })
    .expect(201)
  const id = draft.body.data._id
  const manage = base + '/recruiter/jobs/' + id
  await write(recruiter.patch(manage))
    .send({ ...fields, deadline: pastDeadline })
    .expect(422)
  const listing = base + '/jobs/' + id
  assert.deepEqual(draft.body.data.questions, [])
  const publish = await write(recruiter.post(manage + '/publish'))
    .expect(200)
  assert.equal(publish.body.data.status, 'PENDING_APPROVAL')
  await candidate.get(listing).expect(404)
  assert.equal((await candidate.get(base + '/jobs').expect(200)).body.data.total, 0)
  const requestInfo = base + '/admin/jobs/' + id + '/request-info'
  const reason = 'Please confirm how many days per week are on-site.'
  await write(recruiter.post(requestInfo)).send({ reason }).expect(403)
  await write(admin.post(requestInfo)).send({ reason: ' ' }).expect(400)
  const requested = await write(admin.post(requestInfo)).send({ reason }).expect(200)
  assert.equal(requested.body.data.status, 'CHANGES_REQUESTED')
  const requestedJob = await recruiter.get(manage).expect(200)
  assert.equal(requestedJob.body.data.reason, reason)
  await write(admin.post(base + '/admin/jobs/' + id + '/approve')).expect(409)
  await candidate.get(listing).expect(404)
  const response = 'The role requires two on-site days per week.'
  const resubmitted = await write(recruiter.post(manage + '/publish'))
    .send({ response })
    .expect(200)
  assert.equal(resubmitted.body.data.status, 'PENDING_APPROVAL')
  const adminJob = await admin.get(base + '/admin/jobs/' + id).expect(200)
  assert.equal(adminJob.body.data.reviewResponse, response)
  await write(recruiter.post(base + '/admin/jobs/' + id + '/approve')).expect(403)
  await write(admin.post(base + '/admin/jobs/' + id + '/approve')).expect(200)
  const published = await candidate.get(listing).expect(200)
  assert.equal(published.body.data.reviewResponse, undefined)
  await Job.updateOne({ _id: id }, { deadline: new Date(Date.now() - 60000) })
  const expired = await candidate
    .get(base + '/jobs')
    .query({ q: 'Tester' })
    .expect(200)
  assert.equal(expired.body.data.total, 0)
  await write(candidate.post(listing + '/apply'))
    .send({ revision: 0 })
    .expect(409)
  await Job.updateOne({ _id: id }, { deadline: new Date(Date.now() + 60000) })
  const resume = await write(candidate.post(listing + '/application/resume'))
    .attach('file', pdf, 'candidate.pdf')
    .expect(201)
  const [submit] = await Promise.all([
    write(candidate.post(listing + '/apply')).send({
      revision: 0,
      resume: resume.body.data.id,
      consent: true,
      answers: [],
    }),
    write(recruiter.post(manage + '/close')).expect(200),
  ])
  assert.ok([201, 409].includes(submit.status))
  assert.equal(
    await JobApplication.countDocuments({
      job: id,
      submittedAt: { $exists: true },
    }),
    submit.status === 201 ? 1 : 0,
  )
  assert.equal(
    (await candidate.get(listing).expect(200)).body.data.available,
    false,
  )
  const deadline = new Date(Date.now() + 86400000).toISOString()
  const reopen = { deadline }
  await write(recruiter.post(manage + '/reopen'))
    .send({ ...reopen, deadline: new Date(0).toISOString() })
    .expect(409)
  assert.equal(
    (await write(recruiter.post(manage + '/reopen')).send(reopen).expect(200))
      .body.data.status,
    'PENDING_APPROVAL',
  )
  await candidate.get(listing).expect(404)
  await write(admin.post(base + '/admin/jobs/' + id + '/approve')).expect(200)
  await write(recruiter.post(manage + '/close')).expect(200)
  await write(recruiter.post(manage + '/archive')).expect(200)
  await write(recruiter.post(manage + '/reopen')).send(reopen).expect(409)
  assert.equal(
    (await write(recruiter.post(manage + '/unarchive')).expect(200)).body.data.status,
    'CLOSED',
  )
  assert.equal((await candidate.get(base + '/jobs').expect(200)).body.data.total, 0)
  await write(recruiter.post(manage + '/reopen')).send(reopen).expect(200)
  await candidate.get(listing).expect(404)
  await write(admin.post(base + '/admin/jobs/' + id + '/approve')).expect(200)
  assert.equal((await candidate.get(listing).expect(200)).body.data.available, true)
  await write(candidate.delete(manage)).expect(403)
  const paused = await write(recruiter.post(manage + '/pause')).expect(200)
  assert.equal(paused.body.data.status, 'PAUSED')
  assert.equal((await candidate.get(listing).expect(200)).body.data.available, false)
  await write(recruiter.post(manage + '/pause')).expect(409)
  await write(recruiter.post(manage + '/publish')).expect(200)
  await write(admin.post(base + '/admin/jobs/' + id + '/approve')).expect(200)
  await write(recruiter.delete(manage)).expect(200)
  await recruiter.get(manage).expect(404)
  await candidate.get(listing).expect(404)
  await write(recruiter.post(manage + '/unarchive')).expect(404)
  assert.equal((await recruiter.get(base + '/recruiter/jobs').expect(200)).body.data.total, 0)
  assert.equal(
    await JobApplication.countDocuments({ job: id, submittedAt: { $exists: true } }),
    submit.status === 201 ? 1 : 0,
  )
  await write(recruiter.post(manage + '/close')).expect(404)
})
test('publishing, saved jobs, concurrent application submission, tracking, and moderated testimonials', async () => {
  // Drain prior moderation notifications so they don't occupy the retry batch.
  await deliverMarketEmail(async () => {})
  const employer = await account('JOB_POSTER', 'Acme'),
    otherEmployer = await account('JOB_POSTER', 'Other'),
    candidate = await account('JOB_SEEKER', 'Candidate'),
    otherCandidate = await account('JOB_SEEKER', 'OtherCandidate'),
    administrator = await account('ADMIN', 'AdminMarket')
  const r = employer.agent,
    c = candidate.agent,
    a = administrator.agent
  await write(c.post(base + '/job-alerts'))
    .send({
      name: 'Remote TypeScript',
      criteria: { q: 'TypeScript', mode: 'Remote' },
      frequency: 'Instant',
      active: true,
    })
    .expect(201)
  const draft = (
    await write(r.post(base + '/recruiter/jobs'))
      .send(job)
      .expect(201)
  ).body.data
  const path = base + '/jobs/' + draft._id,
    manage = base + '/recruiter/jobs/' + draft._id
  await write(otherEmployer.agent.delete(manage)).expect(404)
  assert.equal((await c.get(base + '/jobs').expect(200)).body.data.total, 0)
  await write(r.post(manage + '/publish'))
    .expect(200)
  await write(a.post(base + '/admin/jobs/' + draft._id + '/approve')).expect(200)
  const published = await Job.findById(draft._id).orFail()
  await queueJobAlerts(published)
  await queueJobAlerts(published)
  assert.equal(
    await Notification.countDocuments({
      user: candidate.id,
      message: /Job alert/,
    }),
    1,
  )
  for (const keyword of ['Engineer', 'Acme', 'TypeScript']) {
    const result = await c
      .get(base + '/jobs')
      .query({
        q: keyword,
        mode: 'Remote',
        employment: 'Full-time',
        min: 600000,
        sort: 'salary-high',
      })
      .expect(200)
    assert.equal(result.body.data.items[0]._id, draft._id)
  }
  await write(c.put(base + '/recently-viewed-jobs/' + draft._id)).expect(200)
  assert.equal(
    (await c.get(base + '/recently-viewed-jobs').expect(200)).body.data.total,
    1,
  )
  await write(c.put(base + '/saved-jobs/' + draft._id)).expect(200)
  await write(c.put(base + '/saved-jobs/' + draft._id)).expect(200)
  assert.equal(
    (await c.get(base + '/saved-jobs').expect(200)).body.data.total,
    1,
  )
  const resume = (
    await write(c.post(path + '/application/resume'))
      .attach('file', pdf, 'candidate.pdf')
      .expect(201)
  ).body.data
  const body = {
    revision: 0,
    consent: true,
    resume: resume.id,
    answers: [true],
  }
  await write(c.put(path + '/application/draft'))
    .send(body)
    .expect(200)
  assert.equal(
    (await c.get(path + '/application').expect(200)).body.data.draft.answers[0],
    true,
  )
  assert.equal(
    (await r.get(manage + '/applications').expect(200)).body.data.total,
    0,
  )
  await write(c.post(path + '/apply'))
    .send({ ...body, answers: ['invalid'] })
    .expect(422)
  await write(otherCandidate.agent.post(path + '/apply'))
    .send(body)
    .expect(422)
  assert.equal(
    (await c.get(base + '/saved-jobs').expect(200)).body.data.total,
    1,
  )
  const [first, second] = await Promise.all([
    write(c.post(path + '/apply'))
      .send({ ...body, answers: [] })
      .expect(201),
    write(c.post(path + '/apply'))
      .send({ ...body, answers: [] })
      .expect(201),
  ])
  assert.equal(first.body.data.id, second.body.data.id)
  const id = first.body.data.id,
    detail = base + '/applications/' + id,
    applicant = base + '/recruiter/applications/' + id
  assert.equal(
    await JobApplication.countDocuments({
      candidate: candidate.id,
      submittedAt: { $exists: true },
    }),
    1,
  )
  assert.equal(
    (await c.get(base + '/saved-jobs').expect(200)).body.data.total,
    0,
  )
  assert.equal(
    (await r.get(manage + '/applications').expect(200)).body.data.total,
    1,
  )
  await otherCandidate.agent.get(detail).expect(404)
  await otherEmployer.agent.get(applicant + '/resume').expect(404)
  await c.get(applicant + '/resume').expect(403)
  await r.get(applicant).expect(200)
  await removeAsset(await UploadedAsset.findById(resume.id).orFail())
  const bytes = await r.get(applicant + '/resume').expect(200)
  assert.deepEqual(bytes.body, pdf)
  await write(r.patch(applicant + '/notes'))
    .send({ notes: 'Confidential hiring note' })
    .expect(200)
  await write(r.patch(applicant + '/status'))
    .send({ status: 'SHORTLISTED' })
    .expect(200)
  await write(r.patch(applicant + '/status'))
    .send({ status: 'SHORTLISTED' })
    .expect(409)
  const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  const interview = {
    at: day + 'T04:15:00.000Z',
    timezone: 'Asia/Kolkata',
    mode: 'Online',
    url: 'https://example.com/meeting',
    location: 'Acme reception',
    instructions: 'Bring your portfolio.\nAsk for the hiring team.',
  }
  await write(r.post(applicant + '/interviews'))
    .send({ ...interview, timezone: 'Invalid/Zone' })
    .expect(400)
  await write(r.post(applicant + '/interviews'))
    .send(interview)
    .expect(200)
  const invitation = await EmailDelivery.findOne({
    user: candidate.id,
    subject: 'Interview invitation',
  }).orFail()
  assert.ok(invitation.body?.includes('Hi Candidate Test,'))
  assert.ok(invitation.body?.includes('Job: TypeScript Engineer\nCompany: Acme Studio'))
  assert.ok(invitation.body?.includes('09:45'))
  assert.ok(invitation.body?.includes('Time zone: ' + interview.timezone))
  assert.ok(invitation.body?.includes('Interview mode: ' + interview.mode))
  assert.ok(invitation.body?.includes('Meeting URL: ' + interview.url))
  assert.ok(invitation.body?.includes('Interview location: ' + interview.location))
  assert.ok(invitation.body?.includes('Instructions:\n' + interview.instructions))
  assert.equal(await EmailDelivery.countDocuments({
    user: candidate.id,
    subject: 'Application shortlisted',
  }), 1)
  const viewer = otherCandidate.agent
  const approve = base + '/admin/jobs/' + draft._id + '/approve'
  await write(viewer.put(base + '/saved-jobs/' + draft._id)).expect(200)
  await write(viewer.put(base + '/recently-viewed-jobs/' + draft._id)).expect(200)
  const edited = { ...job, description: 'An updated job description after submission.' }
  const saved = await write(r.patch(manage)).send(edited).expect(200)
  assert.equal(saved.body.data.status, 'DRAFT')
  await write(a.post(approve)).expect(409)
  await viewer.get(path).expect(404)
  const submitted = await write(r.post(manage + '/publish')).expect(200)
  assert.equal(submitted.body.data.status, 'PENDING_APPROVAL')
  for (const list of ['/jobs', '/jobs/recommended', '/saved-jobs', '/recently-viewed-jobs']) {
    const result = await viewer.get(base + list).expect(200)
    assert.equal(result.body.data.total, 0)
  }
  const revised = { ...edited, title: 'Revised Software Engineer' }
  await write(r.patch(manage)).send(revised).expect(200)
  await write(a.post(approve)).expect(409)
  const latest = await write(r.post(manage + '/publish')).expect(200)
  await write(a.post(approve)).send({ reviewedAt: submitted.body.data.updatedAt }).expect(409)
  await viewer.get(path).expect(404)
  await write(a.post(approve)).send({ reviewedAt: latest.body.data.updatedAt }).expect(200)
  assert.equal((await viewer.get(path).expect(200)).body.data.title, revised.title)
  assert.equal((await viewer.get(base + '/saved-jobs').expect(200)).body.data.items[0].title, revised.title)
  const row = (await c.get(detail).expect(200)).body.data
  assert.equal(row.status, 'INTERVIEW_SCHEDULED')
  assert.equal(row.jobSnapshot.description, job.description)
  assert.deepEqual(
    row.timeline.map((e: { type: string }) => e.type),
    ['SUBMITTED', 'VIEWED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED'],
  )
  assert.equal(row.internalNotes, undefined)
  await write(r.post(applicant + '/interviews'))
    .send({ ...interview, instructions: 'Use the revised agenda.' })
    .expect(200)
  const updatedInvitation = await EmailDelivery.findOne({
    user: candidate.id,
    subject: 'Interview updated',
  }).orFail()
  assert.ok(updatedInvitation.body?.includes('Use the revised agenda.'))
  await write(r.delete(applicant + '/interviews')).expect(200)
  const cancelled = (await c.get(detail).expect(200)).body.data
  assert.equal(cancelled.interview, undefined)
  assert.equal(cancelled.timeline.at(-1).type, 'INTERVIEW_CANCELLED')
  await write(c.patch(detail + '/archive')).expect(200)
  await write(c.patch(detail + '/unarchive')).expect(200)
  await write(c.post(detail + '/withdraw'))
    .send({ reason: 'Accepted another position' })
    .expect(200)
  await write(r.post(manage + '/close')).expect(200)
  await write(otherCandidate.agent.post(path + '/apply'))
    .send(body)
    .expect(409)
  assert.equal(
    (await c.get(base + '/applications/stats').expect(200)).body.data.active,
    0,
  )
  assert.equal(
    (await a.get(base + '/admin/applications').expect(200)).body.data.total,
    1,
  )
  await write(c.post(path + '/report'))
    .send({ reason: 'No longer available', description: 'The listing closed.' })
    .expect(201)
  const reports = (await a.get(base + '/admin/job-reports').expect(200)).body
    .data
  await write(
    a.patch(base + '/admin/job-reports/' + reports.items[0]._id + '/status'),
  )
    .send({ status: 'RESOLVED', resolution: 'Confirmed closed.' })
    .expect(200)
  const story = (
    await write(c.post(base + '/testimonials'))
      .send({
        title: 'A better job search',
        content: 'The job tracker helped me keep my application organized.',
        category: 'Platform Experience',
        display: 'first',
        consent: true,
      })
      .expect(201)
  ).body.data
  const status = base + '/admin/testimonials/' + story._id + '/status'
  await write(c.patch(status)).send({ status: 'PUBLISHED' }).expect(403)
  assert.equal(
    (
      await request(app)
        .get(base + '/testimonials/published')
        .expect(200)
    ).body.data.length,
    0,
  )
  await write(a.patch(status)).send({ status: 'APPROVED' }).expect(200)
  await write(a.patch(status)).send({ status: 'PUBLISHED' }).expect(200)
  assert.equal(
    (
      await request(app)
        .get(base + '/testimonials/published')
        .expect(200)
    ).body.data[0].title,
    story.title,
  )
  await write(
    c.post(base + '/testimonials/' + story._id + '/revoke-consent'),
  ).expect(200)
  assert.equal(
    (
      await request(app)
        .get(base + '/testimonials/published')
        .expect(200)
    ).body.data.length,
    0,
  )
  await deliverMarketEmail(async () => {
    throw new Error('Test email provider unavailable')
  })
  const pending = await EmailDelivery.countDocuments({
    attempts: 1,
    sentAt: { $exists: false },
  })
  assert.ok(pending > 0)
  assert.equal(
    await JobApplication.countDocuments({
      _id: id,
      submittedAt: { $exists: true },
    }),
    1,
  )
  await EmailDelivery.updateMany(
    { attempts: 1 },
    { $set: { dueAt: new Date(0) } },
  )
  const delivered: { to: string; subject: string }[] = []
  await deliverMarketEmail(async (to, subject) => {
    delivered.push({ to, subject })
  })
  for (const subject of ['Application shortlisted', 'Interview invitation', 'Interview updated'])
    assert.deepEqual(delivered.filter((email) => email.subject === subject), [
      { to: 'candidate@example.com', subject },
    ])
  assert.equal(
    await EmailDelivery.countDocuments({
      attempts: 2,
      sentAt: { $exists: true },
    }),
    pending,
  )
})

test('offer details, private document, response and selection follow the owned application', async () => {
  const candidate = await account('JOB_SEEKER', 'OfferCandidate')
  const employer = await account('JOB_POSTER', 'OfferEmployer')
  const outsider = await account('JOB_SEEKER', 'OfferOutsider')
  const profile = await RecruiterProfile.findOne({ user: employer.id }).orFail()
  const job = await Job.create({
    recruiter: employer.id,
    organization: profile.organization,
    title: 'Offer role',
    company: 'Offer Company',
    slug: 'offer-role',
    deadline: new Date(Date.now() + 86400000),
    status: 'PUBLISHED',
    moderation: 'APPROVED',
  })
  const row = await JobApplication.create({
    recruiter: employer.id,
    organization: profile.organization,
    candidate: candidate.id,
    job: job.id,
    reference: 'TEST-OFFER',
    input: {},
    status: 'INTERVIEW_COMPLETED',
    submittedAt: new Date(),
  })
  const path = base + '/applications/' + row.id
  const manage = base + '/recruiter/applications/' + row.id
  await write(employer.agent.patch(manage + '/status'))
    .send({ status: 'SELECTED' })
    .expect(409)
  await write(employer.agent.post(manage + '/offers'))
    .send({
      title: 'Offer role',
      currency: 'INR',
      salary: 1000000,
      period: 'Yearly',
      employment: 'Full-time',
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      joiningDate: new Date(Date.now() + 172800000).toISOString().slice(0, 10),
      message: 'Welcome to the team.',
    })
    .expect(201)
  await write(employer.agent.post(manage + '/offer-document'))
    .attach('file', pdf, {
      filename: 'offer.pdf',
      contentType: 'application/pdf',
    })
    .expect(404)
  await outsider.agent.get(path + '/offer-document').expect(404)
  await candidate.agent.get(path + '/offer-document').expect(404)
  const results = await Promise.all([
    write(candidate.agent.post(path + '/offer-response')).send({
      decision: 'ACCEPTED',
    }),
    write(candidate.agent.post(path + '/offer-response')).send({
      decision: 'ACCEPTED',
    }),
  ])
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409])
  await write(employer.agent.patch(manage + '/status'))
    .send({ status: 'SELECTED' })
    .expect(200)
  const detail = (await candidate.agent.get(path).expect(200)).body.data
  assert.equal(detail.status, 'SELECTED')
  assert.equal(detail.offer.state, 'ACCEPTED')
  assert.equal(
    detail.timeline.filter(
      ({ type }: { type: string }) => type === 'OFFER_ACCEPTED',
    ).length,
    1,
  )
})
