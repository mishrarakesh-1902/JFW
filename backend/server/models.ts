import { Schema, model, type Types } from 'mongoose'
const ref = (name: string) => ({
  type: Schema.Types.ObjectId,
  ref: name,
  required: true,
})
const timestamps = { timestamps: true } as const
const user = new Schema(
  {
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    email: { type: String, unique: true, required: true },
    phone: String,
    referralSource: String,
    passwordHash: { type: String, select: false, required: true },
    role: {
      type: String,
      enum: ['ADMIN', 'JOB_SEEKER', 'JOB_POSTER'],
      required: true,
    },
    verifiedAt: Date,
    emailVerificationMethod: String,
    emailChangedAt: Date,
    pendingEmailChange: {
      type: new Schema({
        email: String,
        digest: String,
        sessionVersion: Number,
        attempts: Number,
        sentAt: Date,
        expiresAt: Date,
      }, { _id: false }),
      select: false,
    },
    accountStatus: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'],
      default: 'ACTIVE',
    },
    accountStatusReason: String,
    sessionVersion: { type: Number, default: 0 },
    termsAt: Date,
    termsVersion: String,
    privacyVersion: String,
    lastLogin: Date,
    personalEmail: Boolean,
    settings: Schema.Types.Mixed,
  },
  timestamps,
)
user.index({ role: 1, accountStatus: 1, createdAt: -1 })
export const User = model('User', user)
const profileFields = {
  user: { ...ref('User'), unique: true },
  sections: { type: Schema.Types.Mixed, default: () => ({}) },
  status: {
    type: String,
    enum: [
      'NOT_STARTED',
      'DRAFT',
      'PENDING_REVIEW',
      'APPROVED',
      'CHANGES_REQUESTED',
      'REJECTED',
    ],
    default: 'NOT_STARTED',
  },
  assets: [{ type: Schema.Types.ObjectId, ref: 'UploadedAsset' }],
  completion: { type: Number, default: 0 },
  step: { type: Number, default: 0 },
  reviewReason: String,
  reviewedAt: Date,
  approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  submittedAt: Date,
}
interface ProfileRecord {
  user: Types.ObjectId
  organization?: Types.ObjectId
  sections: Record<string, Record<string, unknown>>
  status: string
  assets: Types.ObjectId[]
  completion: number
  step: number
  reviewReason?: string
  reviewedAt?: Date
  approvedBy?: Types.ObjectId
  submittedAt?: Date
  createdAt: Date
  updatedAt: Date
}
const profile = (recruiter = false) => {
  const schema = new Schema<ProfileRecord>(
    {
      ...profileFields,
      ...(recruiter ? { organization: ref('Organization') } : {}),
    },
    timestamps,
  )
  schema.index({ status: 1, updatedAt: -1 })
  return schema
}
export const JobSeekerProfile = model('JobSeekerProfile', profile())
export const RecruiterProfile = model('RecruiterProfile', profile(true))
export const Organization = model(
  'Organization',
  new Schema(
    {
      details: Schema.Types.Mixed,
      address: Schema.Types.Mixed,
      verification: Schema.Types.Mixed,
      status: { type: String, default: 'DRAFT' },
    },
    timestamps,
  ),
)
const expiring = {
  user: { ...ref('User'), index: true },
  digest: { type: String, required: true },
  expiresAt: { type: Date, expires: 0, required: true },
}
export const EmailVerificationChallenge = model(
  'EmailVerificationChallenge',
  new Schema(
    { ...expiring, attempts: { type: Number, default: 0 }, sentAt: Date },
    timestamps,
  ),
)
export const OtpSendBudget = model(
  'OtpSendBudget',
  new Schema({
    _id: String,
    count: { type: Number, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  }),
)
export const PasswordResetToken = model(
  'PasswordResetToken',
  new Schema({ ...expiring, email: String }, timestamps),
)
export const RefreshSession = model(
  'RefreshSession',
  new Schema({ ...expiring, sessionVersion: Number }, timestamps),
)
export const UploadedAsset = model(
  'UploadedAsset',
  new Schema(
    {
      owner: { ...ref('User'), index: true },
      kind: String,
      key: String,
      provider: String,
      name: String,
      mime: String,
      size: Number,
    },
    timestamps,
  ),
)
export const VerificationDocument = model(
  'VerificationDocument',
  new Schema(
    { owner: { ...ref('User'), index: true }, asset: ref('UploadedAsset') },
    timestamps,
  ),
)
const actionFields = {
  administrator: ref('User'),
  target: ref('User'),
  targetProfile: { type: Schema.Types.ObjectId },
  profileRevision: Date,
  internalNotes: String,
  action: String,
  previousState: String,
  newState: String,
  reason: String,
}
export const ProfileReview = model(
  'ProfileReview',
  new Schema(actionFields, timestamps),
)
export const AuditLog = model('AuditLog', new Schema(actionFields, timestamps))
export const Notification = model(
  'Notification',
  new Schema(
    {
      user: { ...ref('User'), index: true },
      message: String,
      readAt: Date,
      link: String,
      key: { type: String, unique: true, sparse: true },
    },
    timestamps,
  ),
)

