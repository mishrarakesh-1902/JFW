import { notifyAdministrators } from './market-service.js'
import { Router, type Request } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { authenticate, current, fail, ok, permit } from './core.js'
import { Notification, UploadedAsset } from './models.js'
import { assetInfo, download } from './assets.js'
import { Job, JobAlert, JobReport, Testimonial } from './market-models.js'
import {
  criteria,
  reportReasons,
  storyCategories,
} from '../../shared/marketplace.js'
import {
  audit,
  contains,
  limit,
  oid,
  pageInput,
} from './market-service.js'
export const community = Router()
const candidate = [authenticate, permit('JOB_SEEKER')],
  members = [authenticate, permit('JOB_SEEKER', 'JOB_POSTER')],
  admin = [authenticate, permit('ADMIN')]
const short = z.string().trim().min(1).max(150)
const pagination = z.object({
  page: pageInput,
  q: z.string().max(120).optional(),
  status: z.string().max(40).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
})
const found = async (
  model: typeof Testimonial | typeof JobReport,
  query: z.infer<typeof pagination>,
  search: string[],
) => {
  const filter = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? { $or: search.map((field) => ({ [field]: contains(query.q!) })) }
      : {}),
    ...(query.from || query.to
      ? {
          createdAt: {
            ...(query.from ? { $gte: new Date(query.from) } : {}),
            ...(query.to
              ? { $lte: new Date(query.to + 'T23:59:59.999Z') }
              : {}),
          },
        }
      : {}),
  }
  const [items, total] = await Promise.all([
    model === JobReport
      ? JobReport.find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip((query.page - 1) * limit)
          .limit(limit)
          .lean()
      : Testimonial.find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip((query.page - 1) * limit)
          .limit(limit)
          .lean(),
    model.countDocuments(filter),
  ])
  return { items, total, page: query.page }
}
const alertInput = z.strictObject({
  name: short,
  criteria,
  frequency: z.enum(['Instant', 'Daily', 'Weekly']),
  active: z.boolean(),
})
community.get('/job-alerts', ...candidate, async (_, res) =>
  ok(
    res,
    await JobAlert.find({ candidate: current(res).id })
      .sort({ createdAt: -1 })
      .limit(25),
  ),
)
community.post('/job-alerts', ...candidate, async (req, res) => {
  const candidate = current(res).id
  if ((await JobAlert.countDocuments({ candidate })) >= 25)
    return fail(409, 'You can create up to 25 alerts.')
  ok(
    res,
    await JobAlert.create({ ...alertInput.parse(req.body), candidate }),
    'Job alert created.',
    201,
  )
})
community.patch('/job-alerts/:id', ...candidate, async (req, res) => {
  const row = await JobAlert.findOneAndUpdate(
    { _id: oid.parse(req.params.id), candidate: current(res).id },
    { $set: alertInput.partial().parse(req.body) },
    { new: true },
  )
  if (!row) return fail(404, 'Alert not found.')
  ok(res, row)
})
community.delete('/job-alerts/:id', ...candidate, async (req, res) => {
  await JobAlert.deleteOne({
    _id: oid.parse(req.params.id),
    candidate: current(res).id,
  })
  ok(res)
})
community.get('/notifications', ...admin, async (req, res) => {
  const user = current(res).id,
    page = pageInput.parse(req.query.page)
  const filter = {
    user,
    ...(req.query.unread === 'true' ? { readAt: { $exists: false } } : {}),
  }
  const [items, total, unread] = await Promise.all([
    Notification.find(filter)
      .select('message readAt link createdAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user, readAt: { $exists: false } }),
  ])
  ok(res, { items, total, unread, page })
})
community.get('/notifications/unread-count', ...admin, async (_, res) =>
  ok(res, { unread: await Notification.countDocuments({ user: current(res).id, readAt: { $exists: false } }) }),
)
community.all('/notifications/read-all', ...admin, async (req, res) => {
  if (!['PATCH', 'POST'].includes(req.method)) return fail(405, 'Method not allowed.')
  await Notification.updateMany(
    { user: current(res).id, readAt: { $exists: false } },
    { $set: { readAt: new Date() } },
  )
  ok(res)
})
community.patch('/notifications/:id/read', ...admin, async (req, res) => {
  await Notification.updateOne(
    {
      _id: oid.parse(req.params.id),
      user: current(res).id,
      readAt: { $exists: false },
    },
    { $set: { readAt: new Date() } },
  )
  ok(res)
})
const testimonialInput = z.strictObject({
  title: short,
  content: z.string().trim().min(30).max(2000),
  category: z.enum(storyCategories),
  rating: z.number().int().min(1).max(5).optional(),
  display: z.enum(['full', 'first', 'anonymous']),
  designation: short.optional(),
  company: short.optional(),
  photo: oid.optional(),
  consent: z.literal(true),
})
const published = { status: 'PUBLISHED', consent: true }
const storyProjection =
  'name designation company title content category rating role featured order photo'
community.get('/testimonials/published', async (_, res) => {
  const rows = await Testimonial.find(published)
    .select(storyProjection)
    .sort({ featured: -1, order: 1, _id: -1 })
    .limit(12)
    .lean()
  ok(
    res,
    rows.map(({ photo, ...row }) => ({ ...row, hasPhoto: !!photo })),
  )
})
community.get('/testimonials/published/:id/photo', async (req, res) => {
  const row = await Testimonial.findOne({
    ...published,
    _id: oid.parse(req.params.id),
  }).select('photo user')
  const asset = row?.photo
    ? await UploadedAsset.findOne({
        _id: row.photo,
        owner: row.user,
        kind: 'photo',
      })
    : null
  if (!asset) return fail(404, 'Photo not found.')
  await download(res, asset)
})
community.get('/testimonials/me', ...members, async (_, res) =>
  ok(
    res,
    await Testimonial.find({ user: current(res).id })
      .sort({ createdAt: -1 })
      .limit(30),
  ),
)
async function testimonialData(req: Request, user: ReturnType<typeof current>) {
  const { display, photo, ...input } = testimonialInput.parse(req.body)
  if (
    photo &&
    !(await UploadedAsset.exists({ _id: photo, owner: user.id, kind: 'photo' }))
  )
    return fail(422, 'Choose your own profile photo.')
  return {
    ...input,
    photo: photo ?? null,
    name:
      display === 'anonymous'
        ? 'Anonymous member'
        : display === 'first'
          ? user.firstName
          : user.firstName + ' ' + user.lastName,
    consentAt: new Date(),
  }
}
community.post('/testimonials', ...members, async (req, res) => {
  const user = current(res)
  if (
    (await Testimonial.countDocuments({
      user: user.id,
      status: { $in: ['PENDING_REVIEW', 'APPROVED', 'PUBLISHED'] },
    })) >= 3
  )
    return fail(409, 'You already have three active testimonials.')
  const data = await testimonialData(req, user)
  const row = await Testimonial.create({ ...data, user: user.id, role: user.role })
  await notifyAdministrators('A testimonial is awaiting moderation.', '/app/testimonials', 'testimonial:' + row.id)
  ok(res, row, 'Testimonial sent for review.', 201)
})
community.patch('/testimonials/:id', ...members, async (req, res) => {
  const user = current(res),
    data = await testimonialData(req, user)
  const row = await Testimonial.findOneAndUpdate(
    {
      _id: oid.parse(req.params.id),
      user: user.id,
      status: 'CHANGES_REQUESTED',
    },
    { $set: { ...data, status: 'PENDING_REVIEW', reason: '' } },
    { new: true },
  )
  if (!row)
    return fail(409, 'Only testimonials with requested changes can be edited.')
  ok(res, row)
})
community.post(
  '/testimonials/:id/revoke-consent',
  ...members,
  async (req, res) => {
    const row = await Testimonial.findOneAndUpdate(
      { _id: oid.parse(req.params.id), user: current(res).id },
      { $set: { status: 'UNPUBLISHED', consent: false } },
      { new: true },
    )
    if (!row) return fail(404, 'Testimonial not found.')
    ok(res)
  },
)
community.get('/admin/testimonials', ...admin, async (req, res) =>
  ok(
    res,
    await found(Testimonial, pagination.parse(req.query), ['name', 'title']),
  ),
)
const testimonyTransitions: Record<string, string[]> = {
  APPROVED: ['PENDING_REVIEW'],
  REJECTED: ['PENDING_REVIEW', 'CHANGES_REQUESTED'],
  CHANGES_REQUESTED: ['PENDING_REVIEW'],
  PUBLISHED: ['APPROVED', 'UNPUBLISHED'],
  UNPUBLISHED: ['PUBLISHED'],
}
community.patch(
  '/admin/testimonials/:id/status',
  ...admin,
  async (req, res) => {
    const { status, reason } = z
      .object({
        status: z.enum([
          'APPROVED',
          'REJECTED',
          'CHANGES_REQUESTED',
          'PUBLISHED',
          'UNPUBLISHED',
        ]),
        reason: z.string().max(1000).default(''),
      })
      .parse(req.body)
    if (['REJECTED', 'CHANGES_REQUESTED'].includes(status) && !reason.trim())
      return fail(400, 'A reason is required.')
    const row = await Testimonial.findOneAndUpdate(
      {
        _id: oid.parse(req.params.id),
        status: { $in: testimonyTransitions[status] },
        ...(status === 'PUBLISHED' ? { consent: true } : {}),
      },
      { $set: { status, reason } },
    )
    if (!row)
      return fail(409, 'This testimonial cannot be moved to that status.')
    await audit(
      current(res).id,
      String(row.user),
      'TESTIMONIAL_' + status,
      row.status,
      status,
      reason,
    )
    ok(res)
  },
)
community.patch(
  '/admin/testimonials/:id/featured',
  ...admin,
  async (req, res) => {
    const input = z
      .strictObject({
        featured: z.boolean(),
        order: z.number().int().min(0).max(10000),
      })
      .parse(req.body)
    const row = await Testimonial.findByIdAndUpdate(oid.parse(req.params.id), {
      $set: input,
    })
    if (!row) return fail(404, 'Testimonial not found.')
    await audit(
      current(res).id,
      String(row.user),
      'TESTIMONIAL_ORDER',
      String(row.order),
      String(input.order),
    )
    ok(res)
  },
)
const reportLimit = rateLimit({
  windowMs: 3600000,
  limit: 15,
  keyGenerator: (_, res) => current(res).id,
  message: {
    success: false,
    message: 'Too many job reports. Try again later.',
  },
})
community.post(
  '/jobs/:id/report',
  ...candidate,
  reportLimit,
  async (req, res) => {
    const job = await Job.findOne({
      _id: oid.parse(req.params.id),
      publishedAt: { $exists: true },
    })
    if (!job) return fail(404, 'Job not found.')
    const input = z
      .strictObject({
        reason: z.enum(reportReasons),
        description: z.string().trim().max(2000).default(''),
      })
      .parse(req.body)
    const key = { job: job.id, reporter: current(res).id }
    const result = await JobReport.updateOne(
      key,
      { $setOnInsert: { ...key, ...input } },
      { upsert: true },
    )
    if (!result.upsertedCount)
      return fail(409, 'You already reported this job.')
    await notifyAdministrators('A job listing was reported.', '/app/job-reports', 'report:' + result.upsertedId)
    ok(res, null, 'Report received.', 201)
  },
)
community.get('/admin/job-reports', ...admin, async (req, res) => {
  const result = await found(JobReport, pagination.parse(req.query), [
    'reason',
    'description',
  ])
  const ids = result.items.map((row) => Reflect.get(row, 'job'))
  const jobs = await Job.find({ _id: { $in: ids } })
    .select('title company recruiter status')
    .lean()
  ok(res, {
    ...result,
    items: result.items.map((row) => ({
      ...row,
      jobInfo: jobs.find(
        (job) => String(job._id) === String(Reflect.get(row, 'job')),
      ),
    })),
  })
})
community.patch('/admin/job-reports/:id/status', ...admin, async (req, res) => {
  const { status, resolution } = z
    .object({
      status: z.enum(['INVESTIGATING', 'RESOLVED', 'DISMISSED']),
      resolution: z.string().trim().max(2000).default(''),
    })
    .parse(req.body)
  if (status !== 'INVESTIGATING' && !resolution)
    return fail(400, 'Enter a resolution.')
  const row = await JobReport.findOneAndUpdate(
    {
      _id: oid.parse(req.params.id),
      status:
        status === 'INVESTIGATING'
          ? 'OPEN'
          : { $in: ['OPEN', 'INVESTIGATING'] },
    },
    { $set: { status, resolution, reviewer: current(res).id } },
  )
  if (!row) return fail(409, 'This report cannot be moved to that status.')
  await audit(
    current(res).id,
    String(row.reporter),
    'JOB_REPORT_' + status,
    row.status,
    status,
    resolution,
  )
  ok(res)
})
community.get('/testimonials/photo-option', ...members, async (_, res) => {
  const asset = await UploadedAsset.findOne({
    owner: current(res).id,
    kind: 'photo',
  }).sort({ createdAt: -1 })
  ok(res, asset ? assetInfo(asset) : null)
})
