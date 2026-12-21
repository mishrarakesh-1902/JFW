import { Router } from 'express'
import { isValidObjectId } from 'mongoose'
import { z } from 'zod'
import {
  sectionsFor,
  currentProfileSections,
  sectionSchema,
} from '../../shared/fields.js'
import {
  authenticate,
  atomic,
  current,
  fail,
  ok,
  permit,
  production,
} from './core.js'
import { notifyAdministrators } from './market-service.js'
import { assetInfo, download, receive, removeAsset, upload } from './assets.js'
import {
  JobSeekerProfile,
  RecruiterProfile,
  Organization,
  UploadedAsset,
  VerificationDocument,
  Notification,
} from './models.js'
export const editable = [
  'NOT_STARTED',
  'DRAFT',
  'CHANGES_REQUESTED',
  'APPROVED',
]
export const profiles = (role: string) =>
  role === 'JOB_SEEKER' ? JobSeekerProfile : RecruiterProfile
type Values = Record<string, Record<string, unknown>>
export async function profileData(role: string, id: string) {
  const profile = await profiles(role).findOne({ user: id }).lean()
  if (!profile) return fail(404, 'Profile not found.')
  const assets = (
    await UploadedAsset.find({
      owner: id,
      _id: { $in: profile.assets ?? [] },
    }).sort({ createdAt: -1 })
  ).map(assetInfo)
  const organization = profile.organization
    ? await Organization.findById(profile.organization).lean()
    : null
  const sections = currentProfileSections(
    role,
    (profile.sections ?? {}) as Values,
  )
  const status =
    production && profile.status === 'APPROVED' && !profile.approvedBy
      ? 'CHANGES_REQUESTED'
      : profile.status
  return {
    ...profile,
    status,
    storedStatus: profile.status,
    sections,
    organization,
    assets,
  }
}
export function completion(role: string, sections: Values, kinds: string[]) {
  const steps = sectionsFor(role).filter((step) => step.id !== 'review')
  const missing = steps.flatMap((step) => {
    if (step.id === 'resume') return kinds.includes('resume') ? [] : [step.id]
    const values = sections[step.id] ?? {}
    const payload = Object.fromEntries(
      step.fields.map((field) => [field.key, values[field.key]]),
    )
    return sectionSchema(step.fields, true).safeParse(payload).success
      ? []
      : [step.id]
  })
  return {
    missing,
    completion: Math.round(
      (100 * (steps.length - missing.length)) / steps.length,
    ),
  }
}
export function portal(role: string) {
  const router = Router()
  const model = profiles(role)
  router.use(authenticate, permit(role))
  const get = async (id: string) => {
    const data = await profileData(role, id)
    return {
      ...data,
      ...completion(
        role,
        data.sections,
        data.assets.map((a) => a.kind ?? ''),
      ),
    }
  }
  router.get(['/profile', '/onboarding'], async (_, res) =>
    ok(res, await get(current(res).id)),
  )
  router.get('/dashboard', async (_, res) => {
    const data = await get(current(res).id)
    if (data.status !== 'APPROVED')
      return fail(403, 'Admin approval is required.')
    ok(res, data)
  })
  router.get('/organization', async (_, res) => {
    if (role !== 'JOB_POSTER') return fail(404, 'Resource not found.')
    ok(res, (await get(current(res).id)).organization)
  })
  router.patch(['/profile/:section', '/organization'], async (req, res) => {
    const id = current(res).id
    const data = await get(id)
    if (!editable.includes(data.status ?? ''))
      return fail(409, 'This profile is currently locked for review.')
    const section = sectionsFor(role).find(
      (item) =>
        item.id === (req.params.section ?? 'organization') &&
        item.fields.length > 0,
    )
    if (!section) return fail(404, 'Section not found.')
    const values = sectionSchema(section.fields).parse(req.body)
    const submittedFields = Object.fromEntries(
      section.fields.map((field) => [field.key, values[field.key] ?? null]),
    )
    const updatedSection = { ...data.sections[section.id] }
    for (const field of section.fields) delete updatedSection[field.key]
    Object.assign(updatedSection, values)
    const next = { ...data.sections, [section.id]: updatedSection }
    const progress = completion(
      role,
      next,
      data.assets.map((a) => a.kind ?? ''),
    )
    const nextStatus =
      data.status === 'NOT_STARTED'
        ? 'DRAFT'
        : data.status === 'APPROVED' &&
            (role === 'JOB_POSTER' || progress.missing.length > 0)
          ? 'CHANGES_REQUESTED'
          : data.status
    const result = await model.updateOne(
      { _id: data._id, status: data.storedStatus, updatedAt: data.updatedAt },
      {
        $set: {
          ['sections.' + section.id]: updatedSection,
          status: nextStatus,
          completion: progress.completion,
          step: sectionsFor(role).findIndex((item) => item.id === section.id),
        },
      },
    )
    if (!result.modifiedCount)
      return fail(409, 'The profile changed. Refresh and try again.')
    const field = (
      {
        organization: 'details',
        address: 'address',
        verification: 'verification',
      } as Record<string, string>
    )[section.id]
    if (data.organization && field)
      await Organization.updateOne(
        { _id: data.organization._id },
        {
          $set: {
            ...Object.fromEntries(
              Object.entries(submittedFields).map(([key, value]) => [
                field + '.' + key,
                value,
              ]),
            ),
            status: nextStatus,
          },
        },
      )
    ok(res, await get(id))
  })
  router.post('/profile/submit', async (_, res) => {
    const id = current(res).id
    const data = await get(id)
    if (data.missing.length)
      return fail(
        422,
        'Complete these sections before submitting: ' +
          data.missing.join(', ') +
          '.',
      )
    await atomic(async () => {
      const result = await model.updateOne(
        {
          _id: data._id,
          updatedAt: data.updatedAt,
          status: { $in: ['DRAFT', 'CHANGES_REQUESTED', 'APPROVED'] },
        },
        {
          $set: {
            status: 'PENDING_REVIEW',
            completion: 100,
            submittedAt: new Date(),
          },
        },
      )
      if (!result.modifiedCount)
        return fail(409, 'This profile cannot be submitted right now.')
      if (data.organization)
        await Organization.updateOne(
          { _id: data.organization._id },
          { $set: { status: 'PENDING_REVIEW' } },
        )
      await notifyAdministrators(
        role === 'JOB_POSTER'
          ? 'A company profile is ready for review.'
          : 'A candidate profile is ready for review.',
        '/app/users/' + id,
        'profile:' + id + ':' + data.updatedAt.toISOString(),
      )
      await Notification.create({
        user: id,
        message: 'Your profile was submitted for review.',
        link: '/app/verification',
      })
    })
    ok(res, await get(id))
  })
  if (role === 'JOB_SEEKER')
    router.post('/resume', receive, async (req, res) => {
      const kind = 'resume'
      const user = current(res)
      const data = await get(user.id)
      if (!editable.includes(data.status ?? ''))
        return fail(409, 'Files are locked during review.')
      const asset = await upload(req.file, user.id, kind)
      const retained = data.assets.filter(
        (a) => a.kind !== kind,
      )
      const result = await model.updateOne(
        { _id: data._id, updatedAt: data.updatedAt, status: data.storedStatus },
        {
          $set: {
            assets: [...retained.map((a) => a.id), asset.id],
            status:
              data.status === 'APPROVED'
                ? 'CHANGES_REQUESTED'
                : data.status,
            completion: completion(role, data.sections, [
              ...retained.map((a) => a.kind ?? ''),
              kind,
            ]).completion,
          },
        },
      )
      if (!result.modifiedCount) {
        await removeAsset(asset)
        return fail(409, 'The profile changed. Try again.')
      }
      for (const old of await UploadedAsset.find({
          owner: user.id,
          kind,
          _id: {
            $in: data.assets.filter((a) => a.kind === kind).map((a) => a.id),
          },
        }))
          await removeAsset(old)
      ok(res, assetInfo(asset), 'File uploaded.', 201)
    })
  router.get('/resume', async (_, res) => {
    if (role !== 'JOB_SEEKER') return fail(404, 'File not found.')
    const owner = current(res).id
    const profile = await model.findOne({ user: owner }).select('assets')
    const asset = await UploadedAsset.findOne({
      owner,
      kind: 'resume',
      _id: { $in: profile?.assets ?? [] },
    })
    if (!asset) return fail(404, 'Resume not found.')
    await download(res, asset)
  })
  router.delete(
    ['/resume', '/verification-documents/:id'],
    async (req, res) => {
      const user = current(res)
      const id = req.params.id
      if (
        (role === 'JOB_SEEKER' && id) ||
        (role === 'JOB_POSTER' && !id) ||
        (id && !isValidObjectId(id))
      )
        return fail(404, 'File not found.')
      const data = await get(user.id)
      if (!editable.includes(data.status ?? ''))
        return fail(409, 'Files are locked during review.')
      const matching = data.assets.find((a) =>
        id ? a.id === id && a.kind === 'document' : a.kind === 'resume',
      )
      const asset = matching
        ? await UploadedAsset.findOne({ owner: user.id, _id: matching.id })
        : null
      if (!asset) return fail(404, 'File not found.')
      const result = await model.updateOne(
        { _id: data._id, updatedAt: data.updatedAt, status: data.storedStatus },
        {
          $pull: { assets: asset._id },
          $set: {
            status:
              data.status === 'APPROVED' ? 'CHANGES_REQUESTED' : data.status,
            completion: completion(
              role,
              data.sections,
              data.assets
                .filter((a) => a.id !== asset.id)
                .map((a) => a.kind ?? ''),
            ).completion,
          },
        },
      )
      if (!result.modifiedCount)
        return fail(409, 'The profile changed. Try again.')
      await removeAsset(asset)
      await VerificationDocument.deleteOne({ asset: asset._id })
      ok(res)
    },
  )
  return router
}
export const userId = z.string().regex(/^[a-f0-9]{24}$/)
