import mongoose from 'mongoose'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  annual,
  criteria,
  type JobInput,
  activeStages,
} from '../../shared/marketplace.js'
import { fail, mail, log, origin, production, verifiedEmail } from './core.js'
import {
  User,
  Organization,
  RecruiterProfile,
  JobSeekerProfile,
  Notification,
  AuditLog,
} from './models.js'
import {
  Job,
  JobApplication,
  ApplicationEvent,
  EmailDelivery,
  JobAlert,
  SavedJob,
  JobReport,
  Testimonial,
  type MarketJob,
} from './market-models.js'
export const oid = z.string().regex(/^[a-f0-9]{24}$/)
export const pageInput = z.coerce.number().int().min(1).max(1000).default(1)
export const limit = 15
export const cleanText = (value: string) =>
  value.normalize('NFKC').toLowerCase()
const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const contains = (value: string) => new RegExp(escaped(value), 'i')
const stamp = () => new Date()
export const availability = () => ({
  status: 'PUBLISHED',
  moderation: 'APPROVED',
  deadline: { $gt: stamp() },
})
export const effective = (job: { status: string; deadline: Date }) =>
  ['PUBLISHED', 'PAUSED'].includes(job.status) && job.deadline <= stamp()
    ? 'EXPIRED'
    : job.status
export const key = (...parts: string[]) =>
  createHash('sha256').update(parts.join('|')).digest('hex')
export const approvalEvidence = production
  ? { approvedBy: { $type: 'objectId' as const } }
  : {}
const emailEvidence = production ? { emailVerificationMethod: 'OTP_V2' } : {}
export async function seekerProfile(id: string) {
  const profile = await JobSeekerProfile.findOne({
    user: id,
    status: 'APPROVED',
    ...approvalEvidence,
  }).lean()
  if (!profile) return fail(403, 'An approved candidate profile is required.')
  return profile
}
export async function approvedRecruiterProfile(id: string) {
  const profile = await RecruiterProfile.findOne({
    user: id,
    status: 'APPROVED',
    ...approvalEvidence,
  }).lean()
  if (
    !profile?.organization ||
    !(await Organization.exists({
      _id: profile.organization,
      status: 'APPROVED',
    }))
  )
    return null
  return profile
}
export async function recruiterProfile(id: string) {
  const profile = await approvedRecruiterProfile(id)
  if (!profile)
    return fail(403, 'An approved recruiter and organization are required.')
  return profile
}
export async function eligibleRecruiters() {
  const users = await User.distinct('_id', {
    role: 'JOB_POSTER',
    accountStatus: 'ACTIVE',
    verifiedAt: { $ne: null },
    ...emailEvidence,
  })
  const organizations = await Organization.distinct('_id', {
    status: 'APPROVED',
  })
  return RecruiterProfile.find({
    user: { $in: users },
    organization: { $in: organizations },
    status: 'APPROVED',
    ...approvalEvidence,
  })
    .select('user organization')
    .lean()
}
export async function visibleFilter() {
  const eligible = await eligibleRecruiters()
  return {
    ...availability(),
    recruiter: { $in: eligible.map((row) => row.user) },
    $and: [
      eligible.length
        ? {
            $or: eligible.map(({ user, organization }) => ({
              recruiter: user,
              organization,
            })),
          }
        : { _id: { $exists: false } },
    ],
  }
}
export async function availableJob(id: string) {
  const job = await Job.findOne({ _id: id, ...availability() })
  if (!job) return fail(409, 'This job is no longer accepting applications.')
  const recruiter = await User.exists({
    _id: job.recruiter,
    role: 'JOB_POSTER',
    accountStatus: 'ACTIVE',
    verifiedAt: { $ne: null },
    ...emailEvidence,
  })
  if (!recruiter)
    return fail(409, 'This job is no longer accepting applications.')
  const profile = await recruiterProfile(String(job.recruiter)).catch(
    () => null,
  )
  if (String(profile?.organization) !== String(job.organization))
    return fail(409, 'This job is no longer accepting applications.')
  return job
}
export function jobValues(job: JobInput) {
  return {
    ...job,
    deadline: new Date(job.deadline),
    salaryMin: job.salaryVisible ? job.salaryMin : null,
    salaryMax: job.salaryVisible ? job.salaryMax : null,
    annualMin: job.salaryVisible
      ? annual(job.salaryMin!, job.salaryPeriod)
      : null,
    annualMax: job.salaryVisible
      ? annual(job.salaryMax!, job.salaryPeriod)
      : null,
  }
}
type Search = z.infer<typeof criteria>
export function searchFilter(query: Search) {
  const filter: Record<string, unknown> = {}
  if (query.q) filter.$text = { $search: query.q.replace(/["-]/g, ' ') }
  if (query.location)
    filter.$or = ['city', 'state', 'country'].map((field) => ({
      [field]: contains(query.location!),
    }))
  for (const field of ['company', 'category', 'industry'] as const)
    if (query[field]) filter[field] = contains(query[field]!)
  for (const field of ['employment', 'mode'] as const)
    if (query[field]) filter[field] = { $in: query[field]!.split(',') }
  if (query.skills)
    filter.skills = {
      $all: query.skills.split(',').map((v) => contains(v.trim())),
    }
  if (query.experience) {
    const minimum =
      query.experience === 'fresher' ? 0 : Number(query.experience)
    const maximum = { fresher: 0, '0': 1, '1': 3, '3': 5, '5': 10, '10': 60 }[
      query.experience
    ]
    filter.minExperience = { $lte: maximum }
    filter.maxExperience = { $gte: minimum }
  }
  if (query.days)
    filter.publishedAt = {
      $gte: new Date(Date.now() - Number(query.days) * 86400000),
    }
  if (query.deadline)
    filter.deadline = {
      $gt: stamp(),
      $lte: new Date(Date.now() + 7 * 86400000),
    }
  if (
    query.currency ||
    query.min !== undefined ||
    query.max !== undefined ||
    query.sort?.startsWith('salary')
  )
    filter.currency = query.currency ?? 'INR'
  if (
    query.disclosed ||
    query.min !== undefined ||
    query.max !== undefined ||
    query.sort?.startsWith('salary')
  )
    filter.salaryVisible = true
  if (query.min !== undefined)
    filter.annualMax = { $gte: annual(query.min, query.period ?? 'Annual') }
  if (query.max !== undefined)
    filter.annualMin = { $lte: annual(query.max, query.period ?? 'Annual') }
  for (const field of ['flexible', 'careerBreak', 'returnToWork'] as const)
    if (query[field]) filter[field] = true
  return filter
}
type Profile = Awaited<ReturnType<typeof seekerProfile>>
type JobShape = InstanceType<typeof Job>
export function matchScore(
  job: Pick<
    JobShape,
    | 'title'
    | 'category'
    | 'skills'
    | 'minExperience'
    | 'maxExperience'
    | 'employment'
    | 'mode'
    | 'city'
    | 'salaryVisible'
    | 'currency'
    | 'annualMax'
    | 'returnToWork'
  >,
  profile: Profile | null,
) {
  const sections = profile?.sections ?? {}
  const p = sections.preferences ?? {},
    s = sections.skills ?? {},
    c = sections.career ?? {}
  const has = (value: unknown, item: string) =>
    Array.isArray(value) &&
    value.some((v) => cleanText(String(v)) === cleanText(item))
  const skills = job.skills.filter(
    (skill) =>
      has(sections.personal?.skills, skill) ||
      has(s.technical, skill) ||
      has(s.tools, skill) ||
      has(s.soft, skill),
  )
  const years = Number(c.years ?? 0) + Number(c.months ?? 0) / 12
  const factors: [[number, number, string], ...[number, number, string][]] = [
    [
      35,
      job.skills.length ? skills.length / job.skills.length : 0,
      skills.length ? 'Matches ' + skills.join(', ') : '',
    ],
    [
      25,
      has(p.titles, job.title) || has(p.categories, job.category) ? 1 : 0,
      'Matches your preferred role or category',
    ],
    [
      15,
      c.careerStatus && years >= job.minExperience && years <= job.maxExperience
        ? 1
        : 0,
      'Within your preferred experience range',
    ],
    [10, p.mode === job.mode ? 1 : 0, 'Matches your preferred work mode'],
    [10, has(p.locations, job.city) ? 1 : 0, 'Matches your preferred location'],
    [
      5,
      job.salaryVisible &&
      p.currency === job.currency &&
      typeof p.minimum === 'number' &&
      (job.annualMax ?? 0) >= annual(p.minimum, String(p.period))
        ? 1
        : 0,
      'Meets your minimum salary preference',
    ],
  ]
  const bonus =
    (has(p.employment, job.employment) ? 3 : 0) +
    (p.returnToWork && job.returnToWork ? 2 : 0)
  return {
    score: Math.min(
      100,
      Math.round(
        factors.reduce((sum, [weight, ratio]) => sum + weight * ratio, bonus),
      ),
    ),
    reasons: factors
      .filter(([, ratio, reason]) => ratio && reason)
      .map(([, , reason]) => reason),
  }
}
export function publicJob(job: JobShape, eligible = true) {
  const {
    recruiter,
    moderation,
    reason,
    reviewResponse,
    annualMin,
    annualMax,
    alertsQueuedAt,
    hiringTermsAcceptedAt,
    __marketFence,
    ...view
  } = job.toObject<MarketJob & { _id: unknown; __marketFence?: number }>()
  void recruiter
  void moderation
  void reason
  void reviewResponse
  void annualMin
  void annualMax
  void alertsQueuedAt
  void hiringTermsAcceptedAt
  void __marketFence
  return {
    ...view,
    status: eligible ? effective(job) : 'CLOSED',
    available: eligible && effective(job) === 'PUBLISHED',
    verified: eligible,
    salaryMin: job.salaryVisible ? job.salaryMin : undefined,
    salaryMax: job.salaryVisible ? job.salaryMax : undefined,
  }
}
const locks = new Map<string, Promise<void>>()
export async function withJob<T>(
  id: string,
  work: () => Promise<T>,
): Promise<T> {
  const previous = locks.get(id) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  locks.set(id, current)
  await previous
  try {
    if (process.env.MARKET_TRANSACTIONS === 'true') {
      return await mongoose.connection.transaction(async () => {
        await Job.updateOne(
          { _id: id },
          { $inc: { __marketFence: 1 } },
          { strict: false, timestamps: false },
        )
        return work()
      })
    }
    return await work()
  } finally {
    release()
    if (locks.get(id) === current) locks.delete(id)
  }
}
export const reference = () => 'JFW-' + randomUUID().slice(0, 8).toUpperCase()
export async function event(
  application: string,
  type: string,
  actor: string,
  role: string,
  message: string,
  previous?: string,
  next?: string,
  metadata?: unknown,
) {
  await ApplicationEvent.create({
    application,
    type,
    actor,
    actorRole: role,
    message,
    previous,
    next,
    metadata,
  })
}
export async function notify(
  user: string,
  message: string,
  link: string,
  unique: string,
  options: {
    dueAt?: Date
    alert?: string
    mandatory?: boolean
    email?: { subject: string; body: string }
  } = {},
) {
  const { dueAt = new Date(), alert, mandatory = false, email } = options
  if (
    !alert ||
    (await User.exists({
      _id: user,
      accountStatus: 'ACTIVE',
      'settings.inAppJobAlerts': { $ne: false },
    }))
  )
    await Notification.updateOne(
      { key: unique },
      { $setOnInsert: { user, message, link, key: unique } },
      { upsert: true },
    )
  await EmailDelivery.updateOne(
    { key: unique },
    {
      $setOnInsert: {
        user,
        subject: email?.subject ?? 'Jobs for Women update',
        body:
          (email ? email.body + '\n\nView your application\n' : message + '\n') +
          new URL(link, origin).href,
        dueAt,
        alert,
        mandatory,
      },
    },
    { upsert: true },
  )
}
export async function notifyAdministrators(
  message: string,
  link: string,
  reference: string,
) {
  const reviewers = await User.find({ role: 'ADMIN', accountStatus: 'ACTIVE' })
    .select('_id')
    .lean()
  for (const reviewer of reviewers)
    await Notification.updateOne(
      { key: key('admin-notification', String(reviewer._id), reference) },
      { $setOnInsert: { user: reviewer._id, message, link } },
      { upsert: true },
    )
}

export async function metrics(candidate?: string, recruiter?: string) {
  const applicationFilter = {
    submittedAt: { $exists: true },
    ...(candidate ? { candidate } : {}),
    ...(recruiter ? { recruiter } : {}),
  }
  const jobFilter = { deletedAt: null, ...(recruiter ? { recruiter } : {}) }
  const result = await Promise.all([
    JobApplication.countDocuments(applicationFilter),
    JobApplication.countDocuments({
      ...applicationFilter,
      status: { $in: activeStages },
    }),
    ...[
      'UNDER_REVIEW',
      'SHORTLISTED',
      'INTERVIEW_SCHEDULED',
      'OFFER_RECEIVED',
      'REJECTED',
      'SELECTED',
    ].map((status) =>
      JobApplication.countDocuments({ ...applicationFilter, status }),
    ),
    candidate ? SavedJob.countDocuments({ candidate }) : Promise.resolve(0),
    ...(!candidate
      ? [
          Job.countDocuments(jobFilter),
          Job.countDocuments({ ...jobFilter, ...availability() }),
          Job.countDocuments({ ...jobFilter, status: 'DRAFT' }),
          Job.countDocuments({ ...jobFilter, status: 'PENDING_APPROVAL' }),
          Job.countDocuments({ ...jobFilter, status: 'CLOSED' }),
          Job.countDocuments({
            ...jobFilter,
            status: { $in: ['PUBLISHED', 'PAUSED', 'EXPIRED'] },
            deadline: { $lte: stamp() },
          }),
        ]
      : []),
    ...(!candidate && !recruiter
      ? [
          JobReport.countDocuments({
            status: { $in: ['OPEN', 'INVESTIGATING'] },
          }),
          Testimonial.countDocuments({ status: 'PENDING_REVIEW' }),
          Testimonial.countDocuments({ status: 'PUBLISHED', consent: true }),
        ]
      : []),
  ])
  return Object.fromEntries(
    [
      'submitted',
      'active',
      'underReview',
      'shortlisted',
      'interviews',
      'offers',
      'unsuccessful',
      'selected',
      'saved',
      'jobs',
      'published',
      'drafts',
      'pending',
      'closed',
      'expired',
      'reports',
      'testimonialsPending',
      'testimonialsPublished',
    ]
      .slice(0, result.length)
      .map((label, i) => [label, result[i]]),
  )
}
export async function audit(
  admin: string,
  target: string,
  action: string,
  previousState: string,
  newState: string,
  reason?: string,
) {
  await AuditLog.create({
    administrator: admin,
    target,
    action,
    previousState,
    newState,
    reason,
  })
}
export async function queueJobAlerts(job: JobShape) {
  for await (const alert of JobAlert.find({
    active: true,
    createdAt: { $lte: job.publishedAt ?? stamp() },
  }).cursor()) {
    const query = criteria.parse(alert.criteria ?? {})
    if (
      !(await Job.exists({
        _id: job._id,
        ...availability(),
        ...searchFilter(query),
      }))
    )
      continue
    const delay =
      alert.frequency === 'Weekly'
        ? 7 * 86400000
        : alert.frequency === 'Daily'
          ? 86400000
          : 0
    await notify(
      String(alert.candidate),
      'Job alert: ' + job.title + ' at ' + job.company,
      '/app/find-jobs/' + job.id,
      key('alert', alert.id, job.id),
      { dueAt: new Date(Date.now() + delay), alert: alert.id },
    )
    await JobAlert.updateOne(
      { _id: alert.id },
      { $set: { lastNotificationAt: stamp() } },
    )
  }
  await Job.updateOne(
    { _id: job.id },
    { $set: { alertsQueuedAt: stamp() } },
    { timestamps: false },
  )
}
export async function deliverMarketEmail(send = mail) {
  for (let i = 0; i < 12; i++) {
    const now = stamp(),
      lease = new Date(+now + 120000)
    const message = await EmailDelivery.findOneAndUpdate(
      {
        sentAt: { $exists: false },
        dueAt: { $lte: now },
        attempts: { $lt: 8 },
        $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lt: now } }],
      },
      { $set: { leaseUntil: lease }, $inc: { attempts: 1 } },
      { new: true, sort: { dueAt: 1 } },
    )
    if (!message) return
    try {
      const user = await User.findOne({
        _id: message.user,
        accountStatus: message.mandatory
          ? { $in: ['ACTIVE', 'SUSPENDED'] }
          : 'ACTIVE',
      })
      const alertActive =
        !message.alert ||
        !!(await JobAlert.exists({ _id: message.alert, active: true }))
      if (
        user &&
        verifiedEmail(user) &&
        alertActive &&
        (message.mandatory || user.settings?.emailNotifications !== false)
      )
        await send(
          user.email,
          message.subject ?? 'Jobs for Women update',
          message.body ?? '',
          message.key,
        )
      await EmailDelivery.updateOne(
        { _id: message.id, leaseUntil: lease },
        { $set: { sentAt: stamp() }, $unset: { leaseUntil: 1 } },
      )
    } catch {
      log.warn({ delivery: message.id }, 'Marketplace email delivery failed')
      await EmailDelivery.updateOne(
        { _id: message.id, leaseUntil: lease },
        {
          $set: { dueAt: new Date(Date.now() + 60000 * 2 ** message.attempts) },
          $unset: { leaseUntil: 1 },
        },
      )
    }
  }
}
