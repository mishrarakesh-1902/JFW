import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { authenticate, current, fail, ok, permit } from './core.js'
import {
  Job,
  JobApplication,
  ApplicationEvent,
  SavedJob,
} from './market-models.js'
import { UploadedAsset } from './models.js'
import {
  assetInfo,
  download,
  readAsset,
  receive,
  upload,
  removeAsset,
} from './assets.js'
import {
  activeStages,
  applicationInput,
  interviewInput,
  offerInput,
  stages,
  validAnswer,
} from '../../shared/marketplace.js'
import {
  availableJob,
  contains,
  event,
  key,
  limit,
  metrics,
  notify,
  oid,
  pageInput,
  publicJob,
  approvedRecruiterProfile,
  recruiterProfile,
  reference,
  seekerProfile,
  withJob,
} from './market-service.js'
export const applications = Router()
const candidate = [authenticate, permit('JOB_SEEKER')],
  recruiter = [authenticate, permit('JOB_POSTER')],
  admin = [authenticate, permit('ADMIN')]
const id = (req: Request) => oid.parse(req.params.id)
const now = () => new Date()
const text = z.string().trim().max(2500)
const states = z.enum(stages)
const dates = z.object({
  page: pageInput,
  status: states.optional(),
  archived: z.enum(['true', 'false']).optional(),
  q: z.string().max(120).optional(),
  company: z.string().max(120).optional(),
  employment: z.string().max(80).optional(),
  mode: z.string().max(80).optional(),
  skills: z.string().max(120).optional(),
  minExperience: z.coerce.number().min(0).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  sort: z.enum(['recent', 'updated', 'oldest', 'interview']).optional(),
})
const order = [...activeStages, 'SELECTED']
const withdrawal: readonly string[] = activeStages.filter(
  (status) => !['OFFER_RECEIVED', 'OFFER_ACCEPTED'].includes(status),
)
const due = () => new Date(Date.now() + 30 * 86400000)
type Row = InstanceType<typeof JobApplication>
type Account = ReturnType<typeof current>
type Interview = z.infer<typeof interviewInput>
const recruiterStatuses = [
  'UNDER_REVIEW',
  'SHORTLISTED',
  'INTERVIEW_COMPLETED',
  'SELECTED',
  'REJECTED',
  'CLOSED',
] as const
const statusEmail = {
  UNDER_REVIEW: ['Application under review', 'The hiring team is reviewing your application.'],
  SHORTLISTED: ['Application shortlisted', 'Your application has been shortlisted. The hiring team will share any next steps.'],
  INTERVIEW_COMPLETED: ['Interview completed', 'The hiring team has marked your interview as completed.'],
  SELECTED: ['Application selected', 'Congratulations! The hiring team has selected you for this role.'],
  REJECTED: ['Application decision', 'Thank you for applying. The hiring team has decided not to move forward with your application.'],
  CLOSED: ['Application closed', 'The hiring team has closed your application for this role.'],
} satisfies Record<(typeof recruiterStatuses)[number], [string, string]>

function candidateEmail(row: Row, type: string, interview?: Interview) {
  const status = recruiterStatuses.find((value) => value === type)
  if (!status && !interview && type !== 'INTERVIEW_CANCELLED') return
  const name = String(row.candidateSnapshot?.name || row.input?.name || 'there')
  const title = String(row.jobSnapshot?.title || 'the role')
  const company = String(row.jobSnapshot?.company || 'the employer')
  const greeting = 'Hi ' + name + ',\n\n'
  const context = 'Job: ' + title + '\nCompany: ' + company
  if (interview) {
    const rescheduled = type === 'INTERVIEW_RESCHEDULED'
    const time = new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: interview.timezone,
    }).format(new Date(interview.at))
    const details = [
      'Date and time: ' + time,
      'Time zone: ' + interview.timezone,
      'Interview mode: ' + interview.mode,
      ...(interview.url ? ['Meeting URL: ' + interview.url] : []),
      ...(interview.location ? ['Interview location: ' + interview.location] : []),
      ...(interview.instructions.trim() ? ['Instructions:\n' + interview.instructions] : []),
    ]
    return {
      subject: rescheduled ? 'Interview updated' : 'Interview invitation',
      body: greeting +
        (rescheduled ? 'The hiring team updated your interview details.' : 'The hiring team has invited you to an interview.') +
        '\n\n' + context + '\n' + details.join('\n'),
    }
  }
  if (type === 'INTERVIEW_CANCELLED')
    return {
      subject: 'Interview cancelled',
      body: greeting + 'The hiring team cancelled your scheduled interview.\n\n' + context,
    }
  if (!status) return
  const [subject, message] = statusEmail[status]
  return { subject, body: greeting + message + '\n\n' + context }
}

function snapshot(
  user: Account,
  profile: Awaited<ReturnType<typeof seekerProfile>>,
  input: ReturnType<typeof applicationInput.parse>,
) {
  const p = profile.sections.personal ?? {},
    c = profile.sections.career ?? {},
    skills = profile.sections.skills ?? {},
    preferences = profile.sections.preferences ?? {}
  return {
    name:
      input.name ??
      p.name ??
      [p.firstName ?? user.firstName, p.lastName ?? user.lastName].join(' '),
    email: user.email,
    phone: input.phone ?? p.phone ?? user.phone,
    location:
      input.location ?? [p.city, p.state, p.country].filter(Boolean).join(', '),
    headline: input.headline ?? p.headline,
    designation: c.designation,
    workExperience: p.workExperience,
    experience: Number(c.years ?? 0) + Number(c.months ?? 0) / 12,
    careerStatus: c.careerStatus,
    skills: [
      ...(Array.isArray(p.skills)
        ? p.skills
        : Array.isArray(skills.technical)
          ? skills.technical
          : []),
      ...(Array.isArray(skills.tools) ? skills.tools : []),
    ],
    qualification: p.qualification
      ? [p.qualification]
      : Array.isArray(profile.sections.education?.entries)
        ? profile.sections.education.entries
            .map((e) => e.qualification)
            .filter(Boolean)
        : [],
    expectedSalary: preferences.hideSalary
      ? undefined
      : {
          minimum: preferences.minimum,
          currency: preferences.currency,
          period: preferences.period,
        },
    notice: c.notice,
    availability: c.joiningDate ?? preferences.availability,
  }
}
async function resumeFor(
  user: string,
  profile: Awaited<ReturnType<typeof seekerProfile>>,
  resume?: string,
) {
  return UploadedAsset.findOne({
    owner: user,
    $or: [
      {
        kind: 'resume',
        _id: { $in: profile.assets },
        ...(resume ? { $and: [{ _id: resume }] } : {}),
      },
      ...(resume ? [{ kind: 'application-resume', _id: resume }] : []),
    ],
  }).sort({ createdAt: -1 })
}
async function owned(
  application: string,
  user: Account,
  role: 'candidate' | 'recruiter' | 'admin',
) {
  if (role === 'candidate') await seekerProfile(user.id)
  const selector =
    role === 'candidate'
      ? { candidate: user.id }
      : role === 'recruiter'
        ? {
            recruiter: user.id,
            organization: (await recruiterProfile(user.id)).organization,
            submittedAt: { $exists: true },
          }
        : { submittedAt: { $exists: true } }
  const row = await JobApplication.findOne({
    _id: application,
    ...selector,
  }).select(
    role === 'recruiter'
      ? '+internalNotes -notes -withdrawalReason'
      : '-internalNotes',
  )
  if (!row) return fail(404, 'Application not found.')
  return row
}
async function timeline(row: Row) {
  return ApplicationEvent.find({
    application: row._id,
    visibility: 'CANDIDATE',
  })
    .sort({ createdAt: 1, _id: 1 })
    .select('type message previous next metadata createdAt')
    .limit(200)
    .lean()
}
async function detail(row: Row, role: 'candidate' | 'recruiter' | 'admin') {
  const data = row.toObject()
  const { notes, withdrawalReason, internalNotes, ...shared } = data
  if (role === 'admin')
    return {
      id: row.id,
      reference: row.reference,
      status: row.status,
      jobSnapshot: row.jobSnapshot,
      submittedAt: row.submittedAt,
      updatedAt: row.updatedAt,
      timeline: await timeline(row),
    }
  const resume = row.resume ? await UploadedAsset.findById(row.resume) : null
  return {
    ...shared,
    ...(role === 'candidate' ? { notes, withdrawalReason } : { internalNotes }),
    resume: resume ? assetInfo(resume) : null,
    timeline: await timeline(row),
  }
}
applications.get('/jobs/:id/application', ...candidate, async (req, res) => {
  const user = current(res),
    jobId = id(req),
    profile = await seekerProfile(user.id)
  const row = await JobApplication.findOne({ candidate: user.id, job: jobId })
  if (row?.submittedAt) return ok(res, { submitted: row.id })
  const job = await availableJob(jobId),
    resume = await resumeFor(user.id, profile, row?.input.resume)
  const currentResume = await resumeFor(user.id, profile)
  ok(res, {
    job: publicJob(job),
    draft: row?.input ?? null,
    updatedAt: row?.updatedAt,
    changed: !!row && row.input.revision !== job.revision,
    person: snapshot(
      user,
      profile,
      row?.input ?? applicationInput.parse({ revision: job.revision }),
    ),
    resume: resume ? assetInfo(resume) : null,
    profileResume: currentResume ? assetInfo(currentResume) : null,
  })
})
applications.put(
  '/jobs/:id/application/draft',
  ...candidate,
  async (req, res) => {
    const user = current(res),
      jobId = id(req),
      input = applicationInput.parse(req.body)
    const profile = await seekerProfile(user.id)
    const row = await withJob(jobId, async () => {
      const job = await availableJob(jobId)
      if (input.revision !== job.revision)
        return fail(
          409,
          'Job requirements changed. Reopen the application and review your draft.',
        )
      if (input.resume && !(await resumeFor(user.id, profile, input.resume)))
        return fail(422, 'Choose a resume you own.')
      const existing = await JobApplication.findOne({
        candidate: user.id,
        job: jobId,
      })
      if (existing && existing.status !== 'DRAFT')
        return fail(409, 'An application already exists.')
      const insert = {
        candidate: user.id,
        job: job.id,
        organization: job.organization,
        recruiter: job.recruiter,
        reference: reference(),
        status: 'DRAFT',
      }
      return JobApplication.findOneAndUpdate(
        { candidate: user.id, job: jobId, status: 'DRAFT' },
        {
          $setOnInsert: insert,
          $set: { input, expiresAt: due(), jobSnapshot: publicJob(job) },
        },
        { upsert: true, new: true, setDefaultsOnInsert: false },
      )
    })
    ok(res, { id: row?.id, updatedAt: row?.updatedAt })
  },
)
applications.delete(
  '/jobs/:id/application/draft',
  ...candidate,
  async (req, res) => {
    const user = current(res).id,
      jobId = id(req)
    await withJob(jobId, () =>
      JobApplication.deleteOne({
        candidate: user,
        job: jobId,
        status: 'DRAFT',
      }).exec(),
    )
    ok(res)
  },
)
applications.post(
  '/jobs/:id/application/resume',
  ...candidate,
  receive,
  async (req, res) => {
    const user = current(res).id
    await seekerProfile(user)
    await availableJob(id(req))
    if (
      (await UploadedAsset.countDocuments({
        owner: user,
        kind: 'application-resume',
      })) >= 20
    )
      return fail(
        429,
        'Remove an unused application resume or use your profile resume.',
      )
    const asset = await upload(req.file, user, 'application-resume')
    ok(res, assetInfo(asset), 'Resume uploaded.', 201)
  },
)
applications.get('/application-resumes/:id', ...candidate, async (req, res) => {
  const user = current(res).id
  const asset = await UploadedAsset.findOne({
    _id: id(req),
    owner: user,
    kind: { $in: ['resume', 'application-resume'] },
  })
  if (!asset) return fail(404, 'Resume not found.')
  await download(res, asset)
})
applications.post('/jobs/:id/apply', ...candidate, async (req, res) => {
  const user = current(res),
    jobId = id(req),
    input = applicationInput.parse(req.body)
  const profile = await seekerProfile(user.id)
  const previous = await JobApplication.findOne({
    candidate: user.id,
    job: jobId,
  })
  if (previous?.submittedAt)
    return ok(
      res,
      {
        id: previous.id,
        reference: previous.reference,
        status: previous.status,
      },
      'Application already submitted.',
      201,
    )
  const job = await availableJob(jobId)
  if (input.revision !== job.revision)
    return fail(
      409,
      'Job requirements changed. Reopen the application and review your draft before submitting.',
    )
  const person = snapshot(user, profile, input)
  if (!person.name || !person.phone || !person.location || !input.consent)
    return fail(422, 'Provide contact details and consent before applying.')
  if (job.coverRequired && !input.cover.trim())
    return fail(422, 'This job requires a cover letter.')
  if (
    input.answers.length > 0 &&
    (input.answers.length > job.questions.length ||
      !job.questions.every((question, index) =>
        validAnswer(question, input.answers[index]),
      ))
  )
    return fail(422, 'Review all screening answers before submitting.')
  const resume = await resumeFor(user.id, profile, input.resume)
  if (!resume) return fail(422, 'Choose or upload a resume.')
  const bytes = await readAsset(resume)
  const mime = resume.mime ?? 'application/pdf'
  const version = await upload(
    {
      buffer: bytes,
      size: bytes.length,
      mimetype: mime,
      originalname: resume.name ?? 'Resume.pdf',
    } as Express.Multer.File,
    user.id,
    'submitted-resume',
  )
  let application: Row
  try {
    application = await withJob(jobId, async () => {
      const previous = await JobApplication.findOne({
        candidate: user.id,
        job: jobId,
      })
      if (previous?.submittedAt) return previous
      await seekerProfile(user.id)
      const job = await availableJob(jobId)
      if (input.revision !== job.revision)
        return fail(
          409,
          'Job requirements changed. Reopen the application and review your draft before submitting.',
        )
      const submittedAt = now(),
        savedOrigin = !!(await SavedJob.exists({
          candidate: user.id,
          job: job.id,
        }))
      const row = (await JobApplication.findOneAndUpdate(
        { candidate: user.id, job: jobId, status: 'DRAFT' },
        {
          $setOnInsert: {
            candidate: user.id,
            job: job.id,
            organization: job.organization,
            recruiter: job.recruiter,
            reference: reference(),
          },
          $set: {
            input,
            jobSnapshot: publicJob(job),
            candidateSnapshot: person,
            resume: version._id,
            status: 'SUBMITTED',
            statusAt: submittedAt,
            submittedAt,
            savedOrigin,
          },
          $unset: { expiresAt: 1 },
        },
        { new: true, upsert: true, setDefaultsOnInsert: false },
      ))!
      await event(
        row.id,
        'SUBMITTED',
        user.id,
        user.role!,
        'Application submitted.',
        undefined,
        'SUBMITTED',
      )
      await SavedJob.deleteOne({ candidate: user.id, job: job.id })
      await notify(
        user.id,
        'You applied for ' + job.title + '.',
        '/app/applications/' + row.id,
        key('submitted-candidate', row.id),
      )
      await notify(
        String(job.recruiter),
        'New application for ' + job.title + '.',
        '/app/applicants/' + row.id,
        key('submitted-recruiter', row.id),
      )
      return row
    })
  } catch (error) {
    if (!(await JobApplication.exists({ resume: version._id })))
      await removeAsset(version).catch(() => {})
    throw error
  }
  if (String(application.resume) !== version.id)
    await removeAsset(version).catch(() => {})
  ok(
    res,
    {
      id: application.id,
      reference: application.reference,
      status: application.status,
    },
    'Application submitted.',
    201,
  )
})
applications.get('/applications/stats', ...candidate, async (_, res) =>
  ok(res, await metrics(current(res).id)),
)
async function list(
  req: Request,
  res: Response,
  role: 'candidate' | 'recruiter' | 'admin',
  job?: string,
) {
  const user = current(res)
  const q = dates.parse(req.query)
  const profile = role === 'recruiter' ? await approvedRecruiterProfile(user.id) : null
  if (role === 'recruiter' && !profile)
    return ok(res, { items: [], total: 0, page: q.page })
  const filter: Record<string, unknown> =
    role === 'candidate'
      ? { candidate: user.id }
      : role === 'recruiter'
        ? {
            recruiter: user.id,
            organization: profile?.organization,
            submittedAt: { $exists: true },
          }
        : { submittedAt: { $exists: true } }
  if (job) filter.job = job
  if (q.status) filter.status = q.status
  if (role === 'candidate')
    filter.archivedAt = { $exists: q.archived === 'true' }
  if (q.q)
    filter.$or = [
      { 'jobSnapshot.title': contains(q.q) },
      ...(role === 'recruiter'
        ? [{ 'candidateSnapshot.name': contains(q.q) }]
        : []),
      { reference: contains(q.q) },
    ]
  if (q.company) filter['jobSnapshot.company'] = contains(q.company)
  if (q.employment) filter['jobSnapshot.employment'] = q.employment
  if (q.mode) filter['jobSnapshot.mode'] = q.mode
  if (role === 'recruiter' && q.skills)
    filter['candidateSnapshot.skills'] = contains(q.skills)
  if (role === 'recruiter' && q.minExperience !== undefined)
    filter['candidateSnapshot.experience'] = { $gte: q.minExperience }
  if (q.from || q.to)
    filter.submittedAt = {
      ...(q.from ? { $gte: new Date(q.from) } : {}),
      ...(q.to ? { $lte: new Date(q.to + 'T23:59:59.999Z') } : {}),
    }
  if (q.sort === 'interview')
    filter['interview.at'] = { $gte: now().toISOString() }
  const sort: Record<string, 1 | -1> =
    q.sort === 'updated'
      ? { updatedAt: -1 }
      : q.sort === 'oldest'
        ? { submittedAt: 1 }
        : q.sort === 'interview'
          ? { 'interview.at': 1 }
          : { submittedAt: -1, updatedAt: -1 }
  const [items, total] = await Promise.all([
    JobApplication.find(filter)
      .select(
        'reference status jobSnapshot job submittedAt updatedAt archivedAt interview' +
          (role === 'recruiter'
            ? ' candidateSnapshot.name candidateSnapshot.skills candidateSnapshot.experience'
            : ''),
      )
      .sort({ ...sort, _id: -1 })
      .skip((q.page - 1) * limit)
      .limit(limit)
      .lean(),
    JobApplication.countDocuments(filter),
  ])
  ok(res, { items, total, page: q.page })
}
applications.get('/applications', ...candidate, (req, res) =>
  list(req, res, 'candidate'),
)
applications.get('/recruiter/applications', ...recruiter, (req, res) =>
  list(req, res, 'recruiter'),
)
applications.get(
  '/recruiter/jobs/:id/applications',
  ...recruiter,
  async (req, res) => {
    const job = id(req),
      user = current(res).id,
      p = await recruiterProfile(user)
    if (
      !(await Job.exists({
        _id: job,
        recruiter: user,
        organization: p.organization,
      }))
    )
      return fail(404, 'Job not found.')
    await list(req, res, 'recruiter', job)
  },
)
applications.get('/admin/applications', ...admin, (req, res) =>
  list(req, res, 'admin'),
)
for (const [prefix, role, middleware] of [
  ['/applications', 'candidate', candidate],
  ['/recruiter/applications', 'recruiter', recruiter],
  ['/admin/applications', 'admin', admin],
] as const) {
  applications.get(prefix + '/:id', ...middleware, async (req, res) => {
    const user = current(res),
      row = await owned(id(req), user, role)
    if (role === 'recruiter' && !row.viewedAt) {
      const changed = await JobApplication.updateOne(
        { _id: row._id, viewedAt: { $exists: false } },
        { $set: { viewedAt: now() } },
      )
      if (changed.modifiedCount) {
        await event(
          row.id,
          'VIEWED',
          user.id,
          user.role!,
          'Your application was viewed by the recruiter.',
        )
        await notify(
          String(row.candidate),
          'A recruiter viewed your application.',
          '/app/applications/' + row.id,
          key('viewed', row.id),
        )
      }
    }
    ok(res, await detail(row, role))
  })
  applications.get(prefix + '/:id/timeline', ...middleware, async (req, res) =>
    ok(res, await timeline(await owned(id(req), current(res), role))),
  )
  if (role !== 'admin')
    applications.get(
      prefix + '/:id/resume',
      ...middleware,
      async (req, res) => {
        const row = await owned(id(req), current(res), role)
        const asset = await UploadedAsset.findOne({
          _id: row.resume,
          owner: row.candidate,
        })
        if (!asset || !row.submittedAt)
          return fail(404, 'Submitted resume not found.')
        await download(res, asset)
      },
    )
}
for (const action of ['archive', 'unarchive', 'notes'] as const)
  applications.patch(
    '/applications/:id/' + action,
    ...candidate,
    async (req, res) => {
      const row = await owned(id(req), current(res), 'candidate')
      if (!row.submittedAt)
        return fail(409, 'This action requires a submitted application.')
      if (action === 'notes') row.notes = text.parse(req.body?.notes)
      else row.archivedAt = action === 'archive' ? now() : undefined
      await row.save()
      ok(res, await detail(row, 'candidate'))
    },
  )
applications.patch(
  '/recruiter/applications/:id/notes',
  ...recruiter,
  async (req, res) => {
    const row = await owned(id(req), current(res), 'recruiter')
    row.internalNotes = text.parse(req.body?.notes)
    await row.save()
    ok(res)
  },
)
async function transition(
  row: Row,
  user: Account,
  status: string,
  options: {
    interview?: Interview
    reason?: string
    cancelInterview?: boolean
    offer?: z.infer<typeof offerInput>
  } = {},
) {
  return withJob(String(row.job), async () => {
    const fresh = await JobApplication.findById(row._id).orFail()
    const previous = fresh.status
    if (status === 'SELECTED' && fresh.offer?.state !== 'ACCEPTED')
      return fail(409, 'The candidate must accept an offer before selection.')
    const valid = options.cancelInterview
      ? previous === 'INTERVIEW_SCHEDULED'
      : status === 'WITHDRAWN'
        ? withdrawal.includes(previous as (typeof activeStages)[number])
        : activeStages.includes(previous as (typeof activeStages)[number]) &&
          (status === 'REJECTED' ||
            status === 'CLOSED' ||
            order.indexOf(status as (typeof order)[number]) >
              order.indexOf(previous as (typeof order)[number]) ||
            (status === 'INTERVIEW_SCHEDULED' &&
              previous === status &&
              !!options.interview))
    if (!valid) return fail(409, 'This status transition is unavailable.')
    const update = {
      status,
      statusAt: now(),
      ...(options.interview ? { interview: options.interview } : {}),
      ...(options.offer
        ? { offer: { ...options.offer, state: 'PENDING' } }
        : {}),
      ...(options.reason ? { withdrawalReason: options.reason } : {}),
    }
    const changed = await JobApplication.findOneAndUpdate(
      { _id: row._id, status: previous, updatedAt: fresh.updatedAt },
      {
        $set: update,
        ...(options.cancelInterview ? { $unset: { interview: 1 } } : {}),
      },
      { new: true },
    )
    if (!changed)
      return fail(409, 'This application changed. Refresh and retry.')
    const type = options.cancelInterview
      ? 'INTERVIEW_CANCELLED'
      : options.interview
        ? previous === status
          ? 'INTERVIEW_RESCHEDULED'
          : 'INTERVIEW_SCHEDULED'
        : status
    const label = type.toLowerCase().replaceAll('_', ' ')
    const message = 'Application ' + label + '.'
    await event(
      row.id,
      type,
      user.id,
      user.role!,
      message,
      previous,
      status,
      options.interview,
    )
    const receiver =
      status === 'WITHDRAWN' ? String(row.recruiter) : String(row.candidate)
    const href =
      (status === 'WITHDRAWN' ? '/app/applicants/' : '/app/applications/') +
      row.id
    const email = candidateEmail(changed, type, options.interview)
    await notify(
      receiver,
      message,
      href,
      key('application', row.id, changed.updatedAt.toISOString(), type),
      { email, mandatory: !!email },
    )
    return changed
  })
}
applications.post(
  '/applications/:id/withdraw',
  ...candidate,
  async (req, res) => {
    const user = current(res),
      row = await owned(id(req), user, 'candidate')
    await transition(row, user, 'WITHDRAWN', {
      reason: text.optional().parse(req.body?.reason),
    })
    ok(res, null, 'Application withdrawn.')
  },
)
applications.patch(
  '/recruiter/applications/:id/status',
  ...recruiter,
  async (req, res) => {
    const user = current(res),
      row = await owned(id(req), user, 'recruiter')
    const status = z
      .enum(recruiterStatuses)
      .parse(req.body?.status)
    await transition(row, user, status)
    ok(res)
  },
)
applications.post(
  '/recruiter/applications/:id/interviews',
  ...recruiter,
  async (req, res) => {
    const user = current(res),
      row = await owned(id(req), user, 'recruiter'),
      interview = interviewInput.parse(req.body)
    if (new Date(interview.at) <= now())
      return fail(422, 'Choose an interview time in the future.')
    await transition(row, user, 'INTERVIEW_SCHEDULED', {
      interview: { ...interview, at: new Date(interview.at).toISOString() },
    })
    ok(res)
  },
)
applications.delete(
  '/recruiter/applications/:id/interviews',
  ...recruiter,
  async (req, res) => {
    const user = current(res)
    const row = await owned(id(req), user, 'recruiter')
    await transition(row, user, 'SHORTLISTED', { cancelInterview: true })
    ok(res, null, 'Interview cancelled.')
  },
)

applications.post(
  '/recruiter/applications/:id/offers',
  ...recruiter,
  async (req, res) => {
    const user = current(res)
    const row = await owned(id(req), user, 'recruiter')
    const offer = offerInput.parse(req.body)
    if (
      new Date(offer.expiresAt) <= now() ||
      offer.joiningDate < offer.expiresAt.slice(0, 10)
    )
      return fail(
        422,
        'Choose a future expiry and a joining date on or after expiry.',
      )
    await transition(row, user, 'OFFER_RECEIVED', { offer })
    ok(res, null, 'Offer sent.', 201)
  },
)

applications.post(
  '/applications/:id/offer-response',
  ...candidate,
  async (req, res) => {
    const user = current(res)
    const row = await owned(id(req), user, 'candidate')
    const { decision } = z
      .object({ decision: z.enum(['ACCEPTED', 'DECLINED']) })
      .strict()
      .parse(req.body)
    const response = await withJob(String(row.job), async () => {
      const respondedAt = now()
      const changed = await JobApplication.findOneAndUpdate(
        {
          _id: row.id,
          candidate: user.id,
          status: 'OFFER_RECEIVED',
          'offer.state': 'PENDING',
          'offer.expiresAt': { $gt: respondedAt.toISOString() },
        },
        {
          $set: {
            'offer.state': decision,
            'offer.respondedAt': respondedAt.toISOString(),
            status: 'OFFER_' + decision,
            statusAt: respondedAt,
          },
        },
        { new: true },
      )
      if (!changed) return fail(409, 'This offer is no longer open.')
      const message =
        decision === 'ACCEPTED' ? 'Offer accepted.' : 'Offer declined.'
      await event(
        row.id,
        'OFFER_' + decision,
        user.id,
        user.role!,
        message,
        'OFFER_RECEIVED',
        changed.status,
      )
      await notify(
        String(row.recruiter),
        message,
        '/app/applicants/' + row.id,
        key('offer-response', row.id),
      )
      return message
    })
    ok(res, null, response)
  },
)

for (const [prefix, role, middleware] of [
  ['/applications', 'candidate', candidate],
  ['/recruiter/applications', 'recruiter', recruiter],
] as const) {
  applications.get(
    prefix + '/:id/offer-document',
    ...middleware,
    async (req, res) => {
      const row = await owned(id(req), current(res), role)
      if (!row.offer?.document) return fail(404, 'Offer document not found.')
      const asset = await UploadedAsset.findOne({
        _id: row.offer.document,
        owner: row.recruiter,
        kind: 'offer-document',
      })
      if (!asset) return fail(404, 'Offer document not found.')
      await download(res, asset)
    },
  )
}
