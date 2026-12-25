import { z } from 'zod'
export const employment = [
  'Full-time',
  'Part-time',
  'Internship',
  'Contract',
  'Freelance',
  'Apprenticeship',
  'Temporary',
] as const
export const offerInput = z
  .object({
    title: z.string().trim().min(2).max(120),
    salary: z.coerce.number().positive().max(1_000_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/),
    period: z.enum(['Hourly', 'Monthly', 'Yearly']),
    employment: z.enum(employment),
    joiningDate: z.iso.date(),
    expiresAt: z.iso.datetime(),
    message: z.string().trim().max(2500),
  })
  .strict()
export type Offer = z.infer<typeof offerInput> & {
  state: 'PENDING' | 'ACCEPTED' | 'DECLINED'
  respondedAt?: string
  document?: string
}
export const modes = ['Remote', 'Hybrid', 'On-site'] as const
export const levels = [
  'Fresher',
  'Entry-level',
  'Junior',
  'Mid-level',
  'Senior',
  'Lead',
  'Manager',
  'Executive',
] as const
export const jobStatuses = [
  'DRAFT',
  'PENDING_APPROVAL',
  'CHANGES_REQUESTED',
  'PUBLISHED',
  'PAUSED',
  'CLOSED',
  'EXPIRED',
  'REJECTED',
  'ARCHIVED',
] as const
export const stages = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'INTERVIEW_COMPLETED',
  'OFFER_RECEIVED',
  'OFFER_ACCEPTED',
  'SELECTED',
  'REJECTED',
  'WITHDRAWN',
  'OFFER_DECLINED',
  'CLOSED',
] as const
export const activeStages = stages.slice(1, 8)
export const questionTypes = [
  'short',
  'long',
  'yes-no',
  'single',
  'multiple',
  'number',
  'date',
] as const
export const storyCategories = [
  'Found a Job',
  'Career Restart',
  'Internship Opportunity',
  'Remote Work',
  'Employer Experience',
  'Platform Experience',
] as const
export const reportReasons = [
  'Suspected fraud',
  'Misleading description',
  'Payment requested',
  'Suspicious recruiter',
  'Inappropriate content',
  'Discrimination',
  'Duplicate posting',
  'Incorrect company information',
  'No longer available',
  'Other',
] as const
const short = z.string().trim().min(1).max(150)
const list = z.array(short).max(30)
export const question = z
  .strictObject({
    prompt: short,
    type: z.enum(questionTypes),
    required: z.boolean(),
    options: list,
  })
  .refine(
    (q) =>
      !['single', 'multiple'].includes(q.type) || new Set(q.options).size >= 2,
    'Choice questions need at least two distinct options.',
  )
const jobFields = z.strictObject({
  title: short,
  category: short,
  industry: short,
  department: short,
  description: z.string().trim().min(20).max(12000),
  responsibilities: list,
  qualifications: list,
  skills: list,
  preferredSkills: list,
  benefits: list,
  minExperience: z.number().min(0).max(60),
  maxExperience: z.number().min(0).max(60),
  level: z.enum(levels),
  employment: z.enum(employment),
  mode: z.enum(modes),
  country: short,
  state: short,
  city: short,
  vacancies: z.number().int().min(1).max(10000),
  salaryVisible: z.boolean(),
  salaryMin: z.number().nonnegative().max(1e10).optional(),
  salaryMax: z.number().nonnegative().max(1e10).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  salaryPeriod: z.enum(['Annual', 'Monthly', 'Hourly']),
  deadline: z.iso.datetime({ offset: true }),
  joiningDate: z.iso.date().optional(),
  questions: z.array(question).max(12),
  coverRequired: z.boolean(),
  returnToWork: z.boolean(),
  flexible: z.boolean(),
  careerBreak: z.boolean(),
})
export const jobInput = jobFields.superRefine((job, ctx) => {
  if (job.maxExperience < job.minExperience)
    ctx.addIssue({
      code: 'custom',
      path: ['maxExperience'],
      message: 'Maximum experience must be at least the minimum.',
    })
  if (
    job.salaryVisible &&
    (job.salaryMin === undefined ||
      job.salaryMax === undefined ||
      job.salaryMax < job.salaryMin)
  )
    ctx.addIssue({
      code: 'custom',
      path: ['salaryMax'],
      message: 'Enter a valid disclosed salary range.',
    })
})
export const postingInput = jobFields
  .pick({
    title: true,
    category: true,
    employment: true,
    mode: true,
    country: true,
    state: true,
    city: true,
    level: true,
    minExperience: true,
    maxExperience: true,
    vacancies: true,
    deadline: true,
    description: true,
  })
  .refine((job) => job.maxExperience >= job.minExperience, {
    path: ['maxExperience'],
    message: 'Maximum experience must be at least the minimum.',
  })
export type PostingInput = z.infer<typeof postingInput>
export const annual = (amount: number, period: string) =>
  amount * (period === 'Hourly' ? 2080 : period === 'Monthly' ? 12 : 1)
export type JobInput = z.infer<typeof jobInput>
export const criteria = z.object({
  q: z.string().trim().max(120).optional(),
  location: z.string().trim().max(120).optional(),
  company: short.optional(),
  industry: short.optional(),
  category: short.optional(),
  skills: z.string().max(300).optional(),
  employment: z.string().max(150).optional(),
  mode: z.string().max(80).optional(),
  experience: z.enum(['fresher', '0', '1', '3', '5', '10']).optional(),
  min: z.coerce.number().nonnegative().optional(),
  max: z.coerce.number().nonnegative().optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  period: z.enum(['Annual', 'Monthly', 'Hourly']).optional(),
  disclosed: z.literal('true').optional(),
  verified: z.literal('true').optional(),
  flexible: z.literal('true').optional(),
  careerBreak: z.literal('true').optional(),
  returnToWork: z.literal('true').optional(),
  deadline: z.literal('true').optional(),
  days: z.enum(['1', '3', '7', '14', '30']).optional(),
  sort: z
    .enum([
      'relevant',
      'recent',
      'salary-high',
      'salary-low',
      'deadline',
      'match',
    ])
    .optional(),
})
export const applicationInput = z.strictObject({
  name: short.optional(),
  phone: z
    .string()
    .regex(/^(?:\+91)?[6-9]\d{9}$/)
    .optional(),
  location: short.optional(),
  headline: short.optional(),
  answers: z
    .array(
      z.union([z.string().max(2500), z.number(), z.boolean(), list, z.null()]),
    )
    .max(12)
    .default([]),
  resume: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .optional(),
  cover: z.string().max(6000).default(''),
  consent: z.boolean().default(false),
  revision: z.number().int().nonnegative(),
})
export type ApplicationInput = z.infer<typeof applicationInput>
export function validAnswer(q: z.infer<typeof question>, value: unknown) {
  if (
    value === undefined ||
    value === null ||
    value === '' ||
    (Array.isArray(value) && !value.length)
  )
    return !q.required
  switch (q.type) {
    case 'short':
      return typeof value === 'string' && !!value.trim() && value.length <= 250
    case 'long':
      return typeof value === 'string' && !!value.trim() && value.length <= 2500
    case 'yes-no':
      return typeof value === 'boolean'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'date':
      return z.iso.date().safeParse(value).success
    case 'single':
      return typeof value === 'string' && q.options.includes(value)
    case 'multiple':
      return (
        Array.isArray(value) &&
        value.every((item) => q.options.includes(item)) &&
        new Set(value).size === value.length
      )
  }
}
export const interviewInput = z
  .strictObject({
    at: z.iso.datetime({ offset: true }),
    timezone: short.refine((timeZone) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone })
        return true
      } catch {
        return false
      }
    }, 'Enter a valid time zone, such as Asia/Kolkata.'),
    mode: z.enum(['Online', 'In person', 'Phone']),
    url: z.url({ protocol: /^https$/ }).optional(),
    location: short.optional(),
    instructions: z.string().max(2000).default(''),
  })
  .refine(
    (i) =>
      i.mode === 'Online'
        ? !!i.url
        : i.mode === 'In person'
          ? !!i.location
          : true,
    'Provide the meeting URL or interview location.',
  )
