import type { Offer } from '../../shared/marketplace.js'
import { model, Schema, type Types } from 'mongoose'
import {
  jobStatuses,
  stages,
  type JobInput,
  type ApplicationInput,
} from '../../shared/marketplace.js'
const id = Schema.Types.ObjectId
const timestamps = { timestamps: true } as const
type ID = Types.ObjectId
export type MarketJob = Omit<JobInput, 'deadline'> & {
  deadline: Date
  organization: ID
  recruiter: ID
  company: string
  slug: string
  hiringTermsAcceptedAt?: Date
  status: string
  moderation: string
  reason?: string
  reviewResponse?: string
  revision: number
  publishedAt?: Date
  deletedAt?: Date
  alertsQueuedAt?: Date
  annualMin?: number
  annualMax?: number
  hasLogo?: boolean
  createdAt: Date
  updatedAt: Date
}
const job = new Schema<MarketJob>(
  {
    organization: { type: id, required: true, index: true },
    recruiter: { type: id, required: true, index: true },
    company: { type: String, required: true },
    slug: { type: String, required: true },
    title: { type: String, required: true },
    category: String,
    hiringTermsAcceptedAt: Date,
    industry: String,
    department: String,
    description: String,
    responsibilities: [String],
    qualifications: [String],
    skills: [String],
    preferredSkills: [String],
    benefits: [String],
    minExperience: Number,
    maxExperience: Number,
    level: String,
    employment: String,
    mode: String,
    country: String,
    state: String,
    city: String,
    vacancies: Number,
    salaryVisible: Boolean,
    salaryMin: Number,
    salaryMax: Number,
    currency: String,
    salaryPeriod: String,
    annualMin: Number,
    annualMax: Number,
    deadline: { type: Date, required: true },
    joiningDate: String,
    questions: [Schema.Types.Mixed],
    coverRequired: Boolean,
    returnToWork: Boolean,
    flexible: Boolean,
    careerBreak: Boolean,
    status: { type: String, enum: jobStatuses, default: 'DRAFT' },
    deletedAt: Date,
    moderation: {
      type: String,
      enum: ['UNREVIEWED', 'PENDING', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED'],
      default: 'UNREVIEWED',
    },
    reason: String,
    reviewResponse: String,
    revision: { type: Number, default: 0 },
    publishedAt: Date,
    alertsQueuedAt: Date,
    hasLogo: Boolean,
  },
  timestamps,
)
job.index({ status: 1, moderation: 1, publishedAt: -1, _id: -1 })
job.index({ publishedAt: -1 })
job.index({ status: 1, deadline: 1 })
job.index({ slug: 1 }, { unique: true })
job.index(
  {
    title: 'text',
    company: 'text',
    skills: 'text',
    category: 'text',
    industry: 'text',
    description: 'text',
  },
  { weights: { title: 10, company: 8, skills: 6, category: 4, industry: 2 } },
)
export const Job = model('Job', job)
function relationship(name: string, expires = false) {
  const schema = new Schema(
    {
      candidate: { type: id, required: true },
      job: { type: id, required: true },
      ...(expires ? { expiresAt: { type: Date, expires: 0 } } : {}),
    },
    timestamps,
  )
  schema.index({ candidate: 1, job: 1 }, { unique: true })
  schema.index({ candidate: 1, updatedAt: -1 })
  return model(name, schema)
}
export const SavedJob = relationship('SavedJob')
export const RecentlyViewedJob = relationship('RecentlyViewedJob', true)
export const HiddenRecommendation = relationship('HiddenRecommendation')
type ApplicationRecord = {
  candidate: ID
  job: ID
  organization: ID
  recruiter: ID
  reference: string
  status: string
  input: ApplicationInput
  candidateSnapshot?: Record<string, unknown>
  jobSnapshot?: Record<string, unknown>
  resume?: ID
  submittedAt?: Date
  statusAt?: Date
  archivedAt?: Date
  expiresAt?: Date
  viewedAt?: Date
  notes?: string
  internalNotes?: string
  interview?: Record<string, unknown>
  offer?: Offer
  withdrawalReason?: string
  savedOrigin?: boolean
  createdAt: Date
  updatedAt: Date
}
const application = new Schema<ApplicationRecord>(
  {
    candidate: { type: id, required: true },
    job: { type: id, required: true },
    organization: { type: id, required: true },
    recruiter: { type: id, required: true },
    reference: { type: String, unique: true, required: true },
    status: { type: String, enum: stages, default: 'DRAFT' },
    input: { type: Schema.Types.Mixed, required: true },
    candidateSnapshot: Schema.Types.Mixed,
    jobSnapshot: Schema.Types.Mixed,
    resume: id,
    submittedAt: Date,
    statusAt: Date,
    archivedAt: Date,
    expiresAt: { type: Date, expires: 0 },
    viewedAt: Date,
    notes: String,
    internalNotes: { type: String, select: false },
    interview: Schema.Types.Mixed,
    offer: Schema.Types.Mixed,
    withdrawalReason: String,
    savedOrigin: Boolean,
  },
  timestamps,
)
application.index({ candidate: 1, job: 1 }, { unique: true })
application.index({ candidate: 1, updatedAt: -1 })
application.index({ job: 1, status: 1, submittedAt: -1 })
application.index({ recruiter: 1, status: 1, submittedAt: -1 })
application.index({ resume: 1 })
application.index({ submittedAt: -1 })
export const JobApplication = model('JobApplication', application)
const event = new Schema(
  {
    application: { type: id, required: true },
    type: String,
    previous: String,
    next: String,
    actor: id,
    actorRole: String,
    message: String,
    visibility: { type: String, default: 'CANDIDATE' },
    metadata: Schema.Types.Mixed,
  },
  timestamps,
)
event.index({ application: 1, createdAt: 1 })
event.index({ type: 1, createdAt: 1 })
export const ApplicationEvent = model('ApplicationEvent', event)
const alert = new Schema(
  {
    candidate: { type: id, index: true, required: true },
    name: String,
    criteria: Schema.Types.Mixed,
    frequency: { type: String, enum: ['Instant', 'Daily', 'Weekly'] },
    active: Boolean,
    lastNotificationAt: Date,
  },
  timestamps,
)
export const JobAlert = model('JobAlert', alert)
const testimonial = new Schema(
  {
    user: { type: id, index: true, required: true },
    role: String,
    name: String,
    designation: String,
    company: String,
    title: String,
    content: String,
    category: String,
    rating: Number,
    photo: id,
    consent: Boolean,
    consentAt: Date,
    status: {
      type: String,
      enum: [
        'PENDING_REVIEW',
        'APPROVED',
        'REJECTED',
        'PUBLISHED',
        'UNPUBLISHED',
        'CHANGES_REQUESTED',
      ],
      default: 'PENDING_REVIEW',
    },
    featured: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
    reason: String,
  },
  timestamps,
)
testimonial.index({ status: 1, consent: 1, featured: -1, order: 1 })
export const Testimonial = model('Testimonial', testimonial)
const report = new Schema(
  {
    job: { type: id, required: true },
    reporter: { type: id, required: true },
    reason: String,
    description: String,
    status: {
      type: String,
      enum: ['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED'],
      default: 'OPEN',
    },
    resolution: String,
    reviewer: id,
  },
  timestamps,
)
report.index({ job: 1, reporter: 1 }, { unique: true })
report.index({ status: 1, createdAt: -1 })
export const JobReport = model('JobReport', report)
const delivery = new Schema(
  {
    key: { type: String, unique: true, required: true },
    user: { type: id, required: true },
    subject: String,
    body: String,
    dueAt: Date,
    alert: id,
    attempts: { type: Number, default: 0 },
    mandatory: Boolean,
    sentAt: Date,
    leaseUntil: Date,
  },
  timestamps,
)
delivery.index({ sentAt: 1, dueAt: 1, leaseUntil: 1 })
export const EmailDelivery = model('EmailDelivery', delivery)
