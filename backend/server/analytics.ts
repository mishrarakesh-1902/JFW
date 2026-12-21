import type { Request, Response } from 'express'
import type { PipelineStage } from 'mongoose'
import { z } from 'zod'
import { fail, ok } from './core.js'
import { ApplicationEvent, Job, JobApplication } from './market-models.js'
import { JobSeekerProfile, Organization, RecruiterProfile, User } from './models.js'

const group = (field: string): PipelineStage.FacetPipelineStage[] => [
  { $group: { _id: '$' + field, count: { $sum: 1 } } },
  { $sort: { count: -1, _id: 1 } },
  { $limit: 12 },
]
const trend = (field: string, unit: 'day' | 'month'): PipelineStage.FacetPipelineStage[] => [
  { $group: {
    _id: { $dateToString: { date: '$' + field, format: unit === 'day' ? '%Y-%m-%d' : '%Y-%m' } },
    count: { $sum: 1 },
  } },
  { $sort: { _id: 1 } },
]

export async function analytics(req: Request, res: Response) {
  const filter = z.object({
    days: z.enum(['7', '30', '90', '365']).default('30'),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  }).parse(req.query)
  if (Boolean(filter.from) !== Boolean(filter.to))
    return fail(400, 'Enter both date boundaries.')
  const end = filter.to ? new Date(Date.parse(filter.to) + 86400000) : new Date()
  const start = filter.from ? new Date(filter.from) : new Date(+end - Number(filter.days) * 86400000)
  if (+end <= +start || +end - +start > 366 * 86400000)
    return fail(400, 'Choose a date range of up to one year.')
  const range = { $gte: start, $lt: end }
  const [registrations, companies, jobs, applications, seekers, posters, funnel] = await Promise.all([
    User.aggregate([
      { $match: { role: { $in: ['JOB_SEEKER', 'JOB_POSTER'] }, createdAt: range } },
      { $facet: { registrations: trend('createdAt', +end - +start > 90 * 86400000 ? 'month' : 'day'), roles: group('role') } },
    ]),
    Organization.aggregate([{ $match: { createdAt: range } }, ...trend('createdAt', 'month')]),
    Job.aggregate([
      { $match: { publishedAt: range } },
      { $facet: { publications: trend('publishedAt', 'month'), categories: group('category'), employment: group('employment'), modes: group('mode') } },
    ]),
    JobApplication.aggregate([
      { $match: { submittedAt: range } },
      { $facet: { submissions: trend('submittedAt', 'month'), stages: group('status') } },
    ]),
    JobSeekerProfile.aggregate([{ $match: { createdAt: range } }, ...group('status')]),
    RecruiterProfile.aggregate([{ $match: { createdAt: range } }, ...group('status')]),
    ApplicationEvent.aggregate([
      { $match: { createdAt: range, type: { $in: [
        'SUBMITTED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'OFFER_RECEIVED', 'OFFER_ACCEPTED', 'SELECTED',
      ] } } },
      { $group: { _id: { type: '$type', application: '$application' } } },
      { $group: { _id: '$_id.type', count: { $sum: 1 } } },
    ]),
  ])
  const approvals = new Map<string, number>()
  for (const row of [...seekers, ...posters])
    approvals.set(row._id, (approvals.get(row._id) ?? 0) + row.count)
  ok(res, {
    ...registrations[0],
    ...jobs[0],
    ...applications[0],
    companies,
    funnel: ['SUBMITTED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'OFFER_RECEIVED', 'OFFER_ACCEPTED', 'SELECTED'].map((_id) => ({
      _id,
      count: funnel.find((event) => event._id === _id)?.count ?? 0,
    })),
    approvals: Array.from(approvals, ([_id, count]) => ({ _id, count })),
  })
}
