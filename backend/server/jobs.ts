import { Router, type Request } from 'express'
import { randomUUID } from 'node:crypto'
import { Types } from 'mongoose'
import { z } from 'zod'
import { authenticate, current, fail, ok, permit } from './core.js'
import {
  Job,
  SavedJob,
  RecentlyViewedJob,
  HiddenRecommendation,
  JobApplication,
} from './market-models.js'
import { JobSeekerProfile, Organization, UploadedAsset } from './models.js'
import { readAsset } from './assets.js'
import {
  criteria,
  jobInput,
  jobStatuses,
  postingInput,
} from '../../shared/marketplace.js'
import {
  approvedRecruiterProfile,
  audit,
  availableJob,
  contains,
  effective,
  event,
  jobValues,
  key,
  limit,
  matchScore,
  metrics,
  notify,
  notifyAdministrators,
  oid,
  pageInput,
  publicJob,
  recruiterProfile,
  searchFilter,
  visibleFilter,
  eligibleRecruiters,
  withJob,
} from './market-service.js'

export const jobs = Router()
const candidate = [authenticate, permit('JOB_SEEKER')]
const recruiter = [authenticate, permit('JOB_POSTER')]
const admin = [authenticate, permit('ADMIN')]
const jobId = (req: Request) => oid.parse(req.params.id)
const pagination = z.object({
  page: pageInput,
  status: z.enum(jobStatuses).optional(),
  q: z.string().max(120).optional(),
  company: z.string().max(120).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
})
function inventory(query: z.infer<typeof pagination>) {
  return {
    deletedAt: null,
    ...(query.q ? { $text: { $search: query.q.replace(/["-]/g, ' ') } } : {}),
    ...(query.company ? { company: contains(query.company) } : {}),
    ...(query.status === 'EXPIRED'
      ? {
          status: { $in: ['PUBLISHED', 'PAUSED', 'EXPIRED'] },
          deadline: { $lte: new Date() },
        }
      : query.status
        ? { status: query.status }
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
}
async function list(req: Request, candidateId: string, recommended = false) {
  const profile = await JobSeekerProfile.findOne({ user: candidateId }).lean()
  const { page } = pagination.parse(req.query)
  const query = criteria.parse(req.query),
    common = await visibleFilter()
  const filter = { ...common, ...searchFilter(query) }
  if (recommended) {
    const [hidden, applied] = await Promise.all([
      HiddenRecommendation.distinct('job', { candidate: candidateId }),
      JobApplication.distinct('job', {
        candidate: candidateId,
        submittedAt: { $exists: true },
      }),
    ])
    Object.assign(filter, { _id: { $nin: [...hidden, ...applied] } })
  }
  const sort: Record<string, 1 | -1> =
    query.sort === 'salary-high'
      ? { annualMax: -1 }
      : query.sort === 'salary-low'
        ? { annualMin: 1 }
        : query.sort === 'deadline'
          ? { deadline: 1 }
          : { publishedAt: -1 }
  const ranking = recommended || query.sort === 'match'
  const searchRank =
    !!query.q && (query.sort === 'relevant' || !query.sort) && !ranking
  const stream = Job.find(
    filter,
    searchRank ? { score: { $meta: 'textScore' } } : undefined,
  ).sort(
    searchRank
      ? { score: { $meta: 'textScore' }, publishedAt: -1, _id: -1 }
      : { ...sort, _id: -1 },
  )
  const raw = ranking
    ? await stream.limit(600)
    : await stream.skip((page - 1) * limit).limit(limit)
  const scored = raw.map((job) => ({
    id: job.id,
    job,
    match: matchScore(job, profile),
  }))
  if (ranking) scored.sort((a, b) => b.match.score - a.match.score)
  const rows = ranking ? scored.slice((page - 1) * limit, page * limit) : scored
  const ids = rows.map((row) => row.id)
  const [saved, applied, total] = await Promise.all([
    SavedJob.distinct('job', { candidate: candidateId, job: { $in: ids } }),
    JobApplication.find({
      candidate: candidateId,
      job: { $in: ids },
      submittedAt: { $exists: true },
    })
      .select('job status')
      .lean(),
    ranking ? Promise.resolve(raw.length) : Job.countDocuments(filter),
  ])
  return {
    items: rows.map(({ job, match }) => ({
      ...publicJob(job),
      match,
      saved: saved.some((id) => String(id) === job.id),
      application: applied.find((row) => String(row.job) === job.id),
    })),
    page,
    total,
  }
}
jobs.get('/jobs', ...candidate, async (req, res) =>
  ok(res, await list(req, current(res).id)),
)
jobs.get('/jobs/recommended', ...candidate, async (req, res) =>
  ok(res, await list(req, current(res).id, true)),
)
jobs.get('/jobs/search/suggestions', ...candidate, async (req, res) => {
  const query = criteria.parse(req.query)
  const rows = query.q
    ? await Job.find(
        { ...(await visibleFilter()), ...searchFilter(query) },
        { title: 1, company: 1 },
      )
        .limit(8)
        .lean()
    : []
  ok(
    res,
    [...new Set(rows.flatMap((row) => [row.title, row.company]))].slice(0, 8),
  )
})
jobs.get('/jobs/:id/similar', ...candidate, async (req, res) => {
  const job = await availableJob(jobId(req))
  const rows = await Job.find({
    ...(await visibleFilter()),
    _id: { $ne: job._id },
    $or: [{ category: job.category }, { organization: job.organization }],
  })
    .sort({ publishedAt: -1 })
    .limit(8)
  ok(
    res,
    rows.map((row) => publicJob(row)),
  )
})
jobs.get('/jobs/:id/logo', ...candidate, async (req, res) => {
  const job = await availableJob(jobId(req))
  const profile = await recruiterProfile(String(job.recruiter))
  const asset = await UploadedAsset.findOne({
    _id: { $in: profile.assets },
    owner: job.recruiter,
    kind: 'logo',
  })
  if (!asset) return fail(404, 'Company logo not found.')
  res
    .set('Cache-Control', 'private, max-age=300')
    .type(asset.mime ?? 'image/png')
    .send(await readAsset(asset))
})
jobs.get('/jobs/:id', ...candidate, async (req, res) => {
  const id = jobId(req),
    user = current(res).id
  const profile = await JobSeekerProfile.findOne({ user }).lean()
  const job = await Job.findById(id)
  if (!job?.publishedAt || job.deletedAt || job.moderation !== 'APPROVED')
    return fail(404, 'Job not found.')
  const [visible, company, saved, application, related] = await Promise.all([
    eligibleRecruiters(),
    Organization.findById(job.organization).select('details').lean(),
    SavedJob.exists({ candidate: user, job: id }),
    JobApplication.findOne({
      candidate: user,
      job: id,
      submittedAt: { $exists: true },
    })
      .select('status')
      .lean(),
    Job.find({
      ...(await visibleFilter()),
      _id: { $ne: id },
      $or: [{ category: job.category }, { organization: job.organization }],
    })
      .sort({ publishedAt: -1 })
      .limit(6),
  ])
  const eligible = visible.some(
    (row) =>
      String(row.user) === String(job.recruiter) &&
      String(row.organization) === String(job.organization),
  )
  const details = company?.details ?? {}
  ok(res, {
    ...publicJob(job, eligible),
    match: matchScore(job, profile),
    saved: !!saved,
    application,
    related: related.map((row) => publicJob(row)),
    companyDetails: {
      name: details.displayName,
      description: details.description,
      industry: details.industry,
      size: details.size,
      headquarters: details.headquarters,
      website: details.website,
    },
  })
})
jobs.put('/jobs/:id/hide', ...candidate, async (req, res) => {
  const user = current(res).id
  const job = await availableJob(jobId(req))
  await HiddenRecommendation.updateOne(
    { candidate: user, job: job.id },
    { $setOnInsert: { candidate: user, job: job.id } },
    { upsert: true },
  )
  ok(res)
})
for (const [path, model] of [
  ['saved-jobs', SavedJob],
  ['recently-viewed-jobs', RecentlyViewedJob],
] as const) {
  jobs.get('/' + path, ...candidate, async (req, res) => {
    const user = current(res).id
    const { page } = pagination.parse(req.query)
    const query = criteria.parse(req.query)
    const available = z
      .enum(['all', 'available', 'unavailable'])
      .default('all')
      .parse(req.query.available)
    const filter = searchFilter(query)
    delete filter.$text
    if (query.q)
      filter.$and = [
        { $or: [{ title: contains(query.q) }, { company: contains(query.q) }] },
      ]
    const eligibility = await eligibleRecruiters()
    const matchAvailable = {
      $and: [
        { $eq: ['$job.status', 'PUBLISHED'] },
        { $eq: ['$job.moderation', 'APPROVED'] },
        { $gt: ['$job.deadline', new Date()] },
        {
          $in: [
            ['$job.recruiter', '$job.organization'],
            {
              $literal: eligibility.map(({ user, organization }) => [
                user,
                organization,
              ]),
            },
          ],
        },
      ],
    }
    const [result] = await model.aggregate([
      { $match: { candidate: new Types.ObjectId(user) } },
      {
        $lookup: {
          from: Job.collection.name,
          localField: 'job',
          foreignField: '_id',
          as: 'job',
        },
      },
      { $unwind: '$job' },
      { $match: { 'job.moderation': 'APPROVED', 'job.deletedAt': null } },
      {
        $match: Object.fromEntries(
          Object.entries(filter)
            .filter(([k]) => !k.startsWith('$'))
            .map(([k, v]) => ['job.' + k, v]),
        ),
      },
      ...(query.q
        ? [
            {
              $match: {
                $or: [
                  { 'job.title': contains(query.q) },
                  { 'job.company': contains(query.q) },
                ],
              },
            },
          ]
        : []),
      { $set: { available: matchAvailable } },
      ...(available === 'all'
        ? []
        : [{ $match: { available: available === 'available' } }]),
      {
        $sort:
          query.sort === 'deadline'
            ? { 'job.deadline': 1, _id: -1 }
            : { updatedAt: -1, _id: -1 },
      },
      {
        $facet: {
          items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
          count: [{ $count: 'total' }],
        },
      },
    ])
    const rows = (result?.items ?? []) as {
      job: {
        _id: Types.ObjectId
        recruiter: Types.ObjectId
        organization: Types.ObjectId
      }
      available: boolean
      updatedAt: Date
    }[]
    const ids = rows.map((row) => row.job._id)
    const [bookmarks, applied] = await Promise.all([
      path === 'saved-jobs'
        ? Promise.resolve(ids)
        : SavedJob.distinct('job', { candidate: user, job: { $in: ids } }),
      JobApplication.find({
        candidate: user,
        job: { $in: ids },
        submittedAt: { $exists: true },
      })
        .select('job status')
        .lean(),
    ])
    ok(res, {
      page,
      total: result?.count[0]?.total ?? 0,
      items: rows.map((row) => {
        const eligible = eligibility.some(
          (profile) =>
            String(profile.user) === String(row.job.recruiter) &&
            String(profile.organization) === String(row.job.organization),
        )
        const job = publicJob(Job.hydrate(row.job), eligible)
        return {
          ...job,
          available: row.available,
          viewedAt: path === 'recently-viewed-jobs' ? row.updatedAt : undefined,
          saved: bookmarks.some(
            (value) => String(value) === String(row.job._id),
          ),
          application: applied.find(
            (value) => String(value.job) === String(row.job._id),
          ),
        }
      }),
    })
  })
  jobs.put('/' + path + '/:id', ...candidate, async (req, res) => {
    const user = current(res).id
    const id = jobId(req)
    if (path === 'saved-jobs') {
      await availableJob(id)
      await withJob(id, async () => {
        if (
          await JobApplication.exists({
            candidate: user,
            job: id,
            submittedAt: { $exists: true },
          })
        )
          return fail(409, 'This job is already in your application tracker.')
        await model.updateOne(
          { candidate: user, job: id },
          { $setOnInsert: { candidate: user, job: id } },
          { upsert: true },
        )
      })
    } else {
      if (!(await Job.exists({ _id: id, publishedAt: { $exists: true } })))
        return fail(404, 'Job not found.')
      await model.updateOne(
        { candidate: user, job: id },
        { $set: { expiresAt: new Date(Date.now() + 90 * 86400000) } },
        { upsert: true },
      )
      const old = await model
        .find({ candidate: user })
        .sort({ updatedAt: -1, _id: -1 })
        .skip(100)
        .select('_id')
        .limit(100)
        .lean()
      if (old.length)
        await model.deleteMany({ _id: { $in: old.map((row) => row._id) } })
    }
    ok(res)
  })
  jobs.delete(
    '/' + path + (path === 'saved-jobs' ? '/:id' : ''),
    ...candidate,
    async (req, res) => {
      const candidate = current(res).id
      await model.deleteMany({
        candidate,
        ...(path === 'saved-jobs' ? { job: jobId(req) } : {}),
      })
      ok(res)
    },
  )
}
jobs.get('/recruiter/jobs/stats', ...recruiter, async (_, res) => {
  const user = current(res).id
  ok(res, await metrics(undefined, user))
})
jobs.get('/recruiter/jobs', ...recruiter, async (req, res) => {
  const q = pagination.parse(req.query),
    user = current(res).id
  const p = await approvedRecruiterProfile(user)
  if (!p) return ok(res, { items: [], total: 0, page: q.page })
  const filter = {
    ...inventory(q),
    recruiter: user,
    organization: p.organization,
  }
  const [items, total] = await Promise.all([
    Job.find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .skip((q.page - 1) * limit)
      .limit(limit),
    Job.countDocuments(filter),
  ])
  ok(res, {
    items: items.map((j) => ({ ...j.toObject(), status: effective(j) })),
    total,
    page: q.page,
  })
})
jobs.post('/recruiter/jobs', ...recruiter, async (req, res) => {
  const user = current(res).id,
    p = await recruiterProfile(user)
  const company = await Organization.findById(p.organization)
    .select('details')
    .orFail()
  const values = postingInput.or(jobInput).parse(req.body)
  const deadline = new Date(values.deadline)
  if (+deadline <= Date.now())
    return fail(422, 'Choose an application deadline in the future.')
  const hasLogo = !!(await UploadedAsset.exists({
    owner: user,
    kind: 'logo',
    _id: { $in: p.assets },
  }))
  const job = await Job.create({
    ...('industry' in values
      ? jobValues(values)
      : {
          ...values,
          industry: company.details?.industry,
          deadline,
        }),
    recruiter: user,
    organization: p.organization,
    company: company.details?.displayName ?? 'Employer',
    hasLogo,
    slug:
      values.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 90) +
      '-' +
      randomUUID().slice(0, 8),
  })
  ok(res, job, 'Job draft created.', 201)
})
async function ownedJob(id: string, user: string) {
  const p = await recruiterProfile(user)
  const job = await Job.findOne({
    _id: id,
    deletedAt: null,
    recruiter: user,
    organization: p.organization,
  })
  if (!job) return fail(404, 'Job not found.')
  return job
}
jobs.get('/recruiter/jobs/:id', ...recruiter, async (req, res) => {
  const job = await ownedJob(jobId(req), current(res).id)
  ok(res, { ...job.toObject(), status: effective(job) })
})
jobs.delete('/recruiter/jobs/:id', ...recruiter, async (req, res) => {
  const id = jobId(req)
  await withJob(id, async () => {
    const job = await ownedJob(id, current(res).id)
    // Keep the job reference for submitted applications and their history.
    job.status = 'ARCHIVED'
    job.deletedAt = new Date()
    await job.save()
    await SavedJob.deleteMany({ job: id })
    await RecentlyViewedJob.deleteMany({ job: id })
  })
  ok(res, null, 'Job deleted.')
})
jobs.patch('/recruiter/jobs/:id', ...recruiter, async (req, res) => {
  const id = jobId(req),
    user = current(res).id,
    values = postingInput.or(jobInput).parse(req.body)
  ok(
    res,
    await withJob(id, async () => {
      const job = await ownedJob(id, user)
      if (['CLOSED', 'ARCHIVED'].includes(effective(job)))
        return fail(409, 'This job can no longer be edited.')
      const deadline = new Date(values.deadline)
      if (+deadline !== +job.deadline && +deadline <= Date.now())
        return fail(422, 'Choose an application deadline in the future.')
      if ('industry' in values) {
        if (
          JSON.stringify(job.questions) !== JSON.stringify(values.questions) ||
          job.coverRequired !== values.coverRequired
        )
          job.revision++
        job.set(jobValues(values))
      } else {
        job.set({ ...values, deadline })
      }
      if (['PUBLISHED', 'PAUSED', 'EXPIRED', 'PENDING_APPROVAL'].includes(job.status)) {
        job.status = 'DRAFT'
        job.moderation = 'UNREVIEWED'
        job.reviewResponse = undefined
      }
      await job.save()
      return job
    }),
  )
})
for (const action of ['publish', 'reopen', 'pause', 'close', 'archive', 'unarchive'] as const)
  jobs.post('/recruiter/jobs/:id/' + action, ...recruiter, async (req, res) => {
    const id = jobId(req),
      user = current(res).id
    const result = await withJob(id, async () => {
      const job = await ownedJob(id, user)
      if (action === 'publish' || action === 'reopen') {
        const reopen = action === 'reopen'
        const deadline = reopen
          ? new Date(postingInput.shape.deadline.parse(req.body?.deadline))
          : job.deadline
        if (
          (reopen
            ? job.status !== 'CLOSED'
            : !['DRAFT', 'PAUSED', 'REJECTED', 'CHANGES_REQUESTED'].includes(job.status)) ||
          deadline <= new Date()
        )
          return fail(
            409,
            reopen
              ? 'Only closed jobs with a future deadline can be reopened.'
              : 'This job needs a future deadline and a publishable status.',
          )
        if (job.status === 'CHANGES_REQUESTED') {
          job.reviewResponse = z.string().trim().max(3000).optional()
            .parse(req.body?.response) || undefined
        }
        job.deadline = deadline
        job.status = 'PENDING_APPROVAL'
        job.moderation = 'PENDING'
      } else if (action === 'pause' && effective(job) === 'PUBLISHED')
        job.status = 'PAUSED'
      else if (
        action === 'close' &&
        ['PUBLISHED', 'PAUSED', 'PENDING_APPROVAL'].includes(job.status)
      )
        job.status = 'CLOSED'
      else if (
        action === 'archive' &&
        ['CLOSED', 'REJECTED', 'EXPIRED', 'DRAFT', 'CHANGES_REQUESTED'].includes(effective(job))
      )
        job.status = 'ARCHIVED'
      else if (action === 'unarchive' && job.status === 'ARCHIVED')
        job.status = job.publishedAt ? 'CLOSED' : 'DRAFT'
      else
        return fail(
          409,
          'This action is unavailable for the current job status.',
        )
      await job.save()
      if (action === 'publish' || action === 'reopen')
        await notifyAdministrators(
          job.publishedAt ? 'An edited job is awaiting moderation.' : 'A job is awaiting moderation.',
          '/app/job-approvals',
          'job:' + job.id + ':' + job.updatedAt.toISOString(),
        )
      if (action === 'close') {
        for await (const application of JobApplication.find({
          job: id,
          submittedAt: { $exists: true },
        })
          .select('_id')
          .cursor())
          await event(
            application.id,
            'JOB_CLOSED',
            user,
            'JOB_POSTER',
            'The employer closed this job listing.',
          )
      }
      return job
    })
    ok(res, result)
  })
jobs.get('/admin/jobs/stats', ...admin, async (_, res) =>
  ok(res, await metrics()),
)
jobs.get('/admin/jobs', ...admin, async (req, res) => {
  const q = pagination.parse(req.query),
    filter = inventory(q)
  const [rows, total] = await Promise.all([
    Job.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * limit)
      .limit(limit),
    Job.countDocuments(filter),
  ])
  ok(res, {
    items: rows.map((j) => ({ ...j.toObject(), status: effective(j) })),
    total,
    page: q.page,
  })
})
jobs.get('/admin/jobs/:id', ...admin, async (req, res) => {
  const job = await Job.findOne({ _id: jobId(req), deletedAt: null })
  if (!job) return fail(404, 'Job not found.')
  ok(res, job)
})
for (const action of ['approve', 'reject', 'request-info', 'unpublish'] as const)
  jobs.post('/admin/jobs/:id/' + action, ...admin, async (req, res) => {
    const id = jobId(req),
      administrator = current(res).id
    const { reason, reviewedAt } = z
      .object({ reason: z.string().trim().max(1000).default(''), reviewedAt: z.iso.datetime().optional() })
      .parse(req.body ?? {})
    if (action !== 'approve' && !reason)
      return fail(400, 'A moderation reason is required.')
    const job = await withJob(id, async () => {
      const job = await Job.findOne({ _id: id, deletedAt: null })
      if (!job) return fail(404, 'Job not found.')
      const previous = job.status
      if (reviewedAt && reviewedAt !== job.updatedAt.toISOString())
        return fail(409, 'The listing changed. Reload and review the latest version.')
      if (action === 'unpublish' && previous === 'PUBLISHED') {
        job.status = 'PAUSED'
        job.moderation = 'REJECTED'
      } else if (previous === 'PENDING_APPROVAL' && action === 'reject') {
        job.status = 'REJECTED'
        job.moderation = 'REJECTED'
      } else if (previous === 'PENDING_APPROVAL' && action === 'request-info') {
        job.status = 'CHANGES_REQUESTED'
        job.moderation = 'CHANGES_REQUESTED'
        job.reviewResponse = undefined
      } else if (
        previous === 'PENDING_APPROVAL' &&
        action === 'approve' &&
        job.deadline > new Date()
      ) {
        await recruiterProfile(String(job.recruiter))
        job.status = 'PUBLISHED'
        job.moderation = 'APPROVED'
        job.publishedAt = new Date()
      } else return fail(409, 'This moderation action is unavailable.')
      job.reason = reason
      await job.save()
      await audit(
        administrator,
        String(job.recruiter),
        'JOB_' + action.toUpperCase().replaceAll('-', '_'),
        previous,
        job.status,
        reason,
      )
      await notify(
        String(job.recruiter),
        action === 'request-info'
          ? 'More information is needed for "' + job.title + '". ' + reason
          : 'Job ' + job.title + ' was ' + action + 'd.',
        action === 'request-info' ? '/app/jobs/' + job.id : '/app/jobs',
        key('job', job.id, job.updatedAt.toISOString()),
      )
      return job
    })
    ok(res, job)
  })
