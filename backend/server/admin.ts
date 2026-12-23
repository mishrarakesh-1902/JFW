import { Router } from 'express'
import { z } from 'zod'
import {
  authenticate,
  atomic,
  verifiedEmail,
  current,
  fail,
  ok,
  permit,
  publicUser,
} from './core.js'
import {
  AuditLog,
  JobSeekerProfile,
  RecruiterProfile,
  Organization,
  ProfileReview,
  RefreshSession,
  UploadedAsset,
  User,
} from './models.js'
import { profileData, profiles, userId } from './profile.js'
import { download } from './assets.js'
import { analytics } from './analytics.js'
import { approvalEvidence, key, notify } from './market-service.js'
import { randomUUID } from 'node:crypto'
export const admin = Router()
admin.use(authenticate, permit('ADMIN'))
const profileModels = [JobSeekerProfile, RecruiterProfile]
const profileCount = async (status: string) =>
  (
    await Promise.all(
      profileModels.map((model) => model.countDocuments({ status, ...(status === 'APPROVED' ? approvalEvidence : {}) })),
    )
  ).reduce((a, b) => a + b, 0)
admin.get('/analytics', analytics)
admin.get('/settings', async (_, res) =>
  ok(res, { requireJobModeration: true }),
)
admin.patch('/settings', async (req, res) => {
  const { requireJobModeration } = z.strictObject({ requireJobModeration: z.boolean() }).parse(req.body)
  if (!requireJobModeration)
    return fail(409, 'Administrator approval is required for all job listings.')
  ok(res, { requireJobModeration }, 'Job review is required.')
})
async function auditNames<T extends { administrator?: unknown; target?: unknown }>(rows: T[]) {
  if (!rows.length) return []
  const ids = rows.flatMap(row => [row.administrator, row.target]).filter(Boolean)
  const users = await User.find({ _id: { $in: ids } }).select('firstName lastName role').lean()
  const names = new Map(users.map(user => [String(user._id), {
    name: [user.firstName, user.lastName].filter(Boolean).join(' '),
    role: user.role,
  }]))
  return rows.map(row => ({
    ...row,
    administratorName: names.get(String(row.administrator))?.name,
    targetName: names.get(String(row.target))?.name,
    targetRole: names.get(String(row.target))?.role,
  }))
}

admin.get('/dashboard', async (_, res) => {
  const [
    total,
    seekers,
    posters,
    pending,
    pendingSeekers,
    pendingRecruiters,
    verifiedCompanies,
    approved,
    rejected,
    suspended,
    recent,
    activity,
  ] = await Promise.all([
    User.countDocuments({ role: { $ne: 'ADMIN' } }),
    User.countDocuments({ role: 'JOB_SEEKER' }),
    User.countDocuments({ role: 'JOB_POSTER' }),
    profileCount('PENDING_REVIEW'),
    JobSeekerProfile.countDocuments({ status: 'PENDING_REVIEW' }),
    RecruiterProfile.countDocuments({ status: 'PENDING_REVIEW' }),
    Organization.countDocuments({ status: 'APPROVED' }),
    profileCount('APPROVED'),
    profileCount('REJECTED'),
    User.countDocuments({ accountStatus: 'SUSPENDED' }),
    User.find({ role: { $ne: 'ADMIN' } })
      .sort({ createdAt: -1 })
      .limit(5),
    AuditLog.find().sort({ createdAt: -1 }).limit(5).lean(),
  ])
  ok(res, {
    total,
    seekers,
    posters,
    pending,
    pendingSeekers,
    pendingRecruiters,
    verifiedCompanies,
    approved,
    rejected,
    suspended,
    recent: recent.map(publicUser),
    activity: await auditNames(activity),
  })
})
const query = z.object({
  search: z.string().max(120).optional(),
  status: z
    .enum([
      'ACTIVE',
      'SUSPENDED',
      'DEACTIVATED',
      'NOT_STARTED',
      'DRAFT',
      'PENDING_REVIEW',
      'APPROVED',
      'CHANGES_REQUESTED',
      'REJECTED',
    ])
    .optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  sort: z.enum(['newest', 'oldest', 'name']).default('newest'),
  format: z.enum(['csv']).optional(),
})
for (const [path, role] of Object.entries({
  'job-seekers': 'JOB_SEEKER',
  'job-posters': 'JOB_POSTER',
  verifications: null,
  users: null,
}))
  admin.get('/' + path, async (req, res) => {
    const { search, status, from, to, page, sort, format } = query.parse(req.query)
    const filter: Record<string, unknown> = { role: role ?? { $ne: 'ADMIN' } }
    if (search) {
      const pattern = new RegExp(
        search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i',
      )
      filter.$or = ['email', 'firstName', 'lastName'].map((key) => ({
        [key]: pattern,
      }))
    }
    if (from || to)
      filter.createdAt = {
        ...(from ? { $gte: new Date(from) } : {}),
        ...(to ? { $lte: new Date(to + 'T23:59:59.999Z') } : {}),
      }
    const profileStatus = path === 'verifications' ? 'PENDING_REVIEW' : status
    if (
      profileStatus &&
      ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'].includes(profileStatus)
    )
      filter.accountStatus = profileStatus
    else if (profileStatus) {
      const matching = await Promise.all(
        profileModels.map((model) =>
          model.distinct('user', { status: profileStatus }),
        ),
      )
      filter._id = { $in: matching.flat() }
    }
    if (format === 'csv') {
      const users = await User.find(filter).select('role accountStatus createdAt').sort({ createdAt: -1, _id: 1 }).limit(1000).lean()
      const rows = [['Account ID', 'Role', 'Account status', 'Registered at'], ...users.map((user) => [
        String(user._id), user.role ?? '', user.accountStatus ?? '', user.createdAt.toISOString(),
      ])]
      await AuditLog.create({
        administrator: current(res).id,
        target: current(res).id,
        action: 'export-users',
        newState: String(users.length),
      })
      return res.attachment('account-statuses.csv').type('text/csv').send(
        rows.map((row) => row.map((value) => {
          const literal = /^[=+@\-\t\r]/.test(value) ? "'" + value : value
          return '"' + literal.replaceAll('"', '""') + '"'
        }).join(',')).join('\r\n'),
      )
    }
    const [users, total] = await Promise.all([
      User.find(filter)
        .sort(
          sort === 'name'
            ? { firstName: 1, _id: 1 }
            : { createdAt: sort === 'newest' ? -1 : 1, _id: 1 },
        )
        .skip((page - 1) * 20)
        .limit(20),
      User.countDocuments(filter),
    ])
    const items = await Promise.all(
      users.map(async (user) => ({
        ...publicUser(user),
        createdAt: user.createdAt,
        status: (
          await profiles(user.role!)
            .findOne({ user: user.id })
            .select('status')
            .lean()
        )?.status,
        personalEmail: user.personalEmail,
      })),
    )
    ok(res, { items, total, page })
  })
admin.get('/organizations', async (req, res) => {
  const input = z.object({
    page: query.shape.page,
    search: query.shape.search,
    status: z.enum(['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED']).optional(),
  }).parse(req.query)
  const search = input.search?.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const filter = {
    ...(input.status ? { status: input.status } : {}),
    ...(search ? { 'details.displayName': new RegExp(search, 'i') } : {}),
  }
  const [rows, total] = await Promise.all([
    Organization.find(filter).sort({ createdAt: -1, _id: -1 })
      .skip((input.page - 1) * 20).limit(20).select('details.displayName status createdAt').lean(),
    Organization.countDocuments(filter),
  ])
  const owners = await RecruiterProfile.find({ organization: { $in: rows.map(({ _id }) => _id) } })
    .select('organization user').lean()
  const byOrganization = new Map(owners.map((owner) => [String(owner.organization), String(owner.user)]))
  ok(res, {
    items: rows.map((row) => ({
      id: row._id,
      name: row.details?.displayName,
      status: row.status,
      createdAt: row.createdAt,
      owner: byOrganization.get(String(row._id)),
    })),
    page: input.page,
    total,
  })
})
admin.get('/audit-logs', async (req, res) => {
  const { page } = query.parse(req.query)
  ok(res, {
    items: await auditNames(await AuditLog.find()
      .sort({ createdAt: -1 })
      .skip((page - 1) * 20)
      .limit(20)
      .lean()),
    total: await AuditLog.countDocuments(),
    page,
  })
})
admin.get('/users/:id', async (req, res) => {
  const user = await User.findOne({
    _id: userId.parse(req.params.id),
    role: { $ne: 'ADMIN' },
  })
  if (!user) return fail(404, 'User not found.')
  ok(res, {
    user: { ...publicUser(user), personalEmail: user.personalEmail, createdAt: user.createdAt, updatedAt: user.updatedAt },
    profile: await profileData(user.role!, user.id),
    history: await ProfileReview.find({ target: user.id }).sort({ createdAt: -1 }).limit(20).lean(),
  })
})
admin.get('/users/:id/assets/:asset', async (req, res) => {
  const owner = userId.parse(req.params.id)
  const assetId = userId.parse(req.params.asset)
  const user = await User.findOne({
    _id: owner,
    role: { $ne: 'ADMIN' },
  }).select('role')
  if (
    !user ||
    !(await profiles(user.role!).exists({ user: owner, assets: assetId }))
  )
    return fail(404, 'File not found.')
  const asset = await UploadedAsset.findOne({ _id: assetId, owner })
  if (!asset) return fail(404, 'File not found.')
  await download(res, asset)
})
const decisions = {
  approve: 'APPROVED',
  reject: 'REJECTED',
  'request-changes': 'CHANGES_REQUESTED',
  suspend: 'SUSPENDED',
  reactivate: 'ACTIVE',
} as const
admin.post('/users/:id/:action', async (req, res) => {
  const id = userId.parse(req.params.id)
  const action = z
    .enum(['approve', 'reject', 'request-changes', 'suspend', 'reactivate'])
    .parse(req.params.action)
  const { reason, revision, internalNotes } = z
    .object({ reason: z.string().trim().max(1000).optional(), revision: z.iso.datetime().optional(), internalNotes: z.string().trim().max(2500).optional() })
    .parse(req.body)
  if (['reject', 'request-changes', 'suspend'].includes(action) && !reason)
    return fail(400, 'A reason is required.')
  const user = await User.findOne({ _id: id, role: { $ne: 'ADMIN' } })
  if (!user) return fail(404, 'User not found.')
  const newState = decisions[action]
  if (action === 'approve' && !verifiedEmail(user))
    return fail(409, 'The account must verify its email before approval.')
  const notificationKey = key('profile-decision', id, randomUUID())
  await atomic(async () => {
    let previousState: string
    let targetProfile
    let profileRevision
    if (action === 'suspend' || action === 'reactivate') {
      previousState = action === 'suspend' ? 'ACTIVE' : 'SUSPENDED'
      const changed = await User.updateOne(
        { _id: id, accountStatus: previousState },
        {
          $set: { accountStatus: newState, accountStatusReason: action === 'suspend' ? reason : '' },
          ...(action === 'suspend' ? { $inc: { sessionVersion: 1 } } : {}),
        },
      )
      if (!changed.modifiedCount)
        return fail(409, 'Account status does not allow this action.')
      if (action === 'suspend') await RefreshSession.deleteMany({ user: id })
    } else {
      previousState = 'PENDING_REVIEW'
      const result = await profiles(user.role!).findOneAndUpdate(
        {
          user: id,
          status: previousState,
          ...(revision ? { updatedAt: new Date(revision) } : { submittedAt: null }),
        },
        {
          $set: {
            status: newState,
            reviewReason: reason ?? '',
            reviewedAt: new Date(),
            ...(action === 'approve' ? { approvedBy: current(res).id } : {}),
          },
        },
      )
      if (!result) return fail(409, 'Open the latest pending profile before recording a decision.')
      targetProfile = result._id
      profileRevision = result.updatedAt
      if (result.organization)
        await Organization.updateOne(
          { _id: result.organization },
          { $set: { status: newState } },
        )
      await ProfileReview.create({
        administrator: current(res).id,
        target: id,
        targetProfile,
        profileRevision,
        internalNotes,
        action,
        previousState,
        newState,
        reason,
      })
    }
    const message =
      'Your Jobs for Women account update: ' +
      newState.toLowerCase().replaceAll('_', ' ') +
      '.' +
      (reason ? ' ' + reason : '')
    await AuditLog.create({
        administrator: current(res).id,
        target: id,
        targetProfile,
        profileRevision,
        internalNotes,
        action,
        previousState,
        newState,
        reason,
    })
    await notify(id, message, '/app/verification', notificationKey, { mandatory: true })
  })
  ok(res, null, 'Action recorded.')
})
