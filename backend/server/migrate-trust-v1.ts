import mongoose from 'mongoose'
import { AuditLog, JobSeekerProfile, Organization, ProfileReview, RecruiterProfile, User } from './models.js'
import { Job, JobApplication, SavedJob } from './market-models.js'

const uri = process.env.MIGRATION_MONGODB_URI
if (!uri) throw new Error('Set MIGRATION_MONGODB_URI explicitly.')
const apply = process.argv.includes('--apply')
await mongoose.connect(uri, { autoIndex: false, autoCreate: false })
try {
  const database = mongoose.connection.name
  if (apply && database !== process.env.MIGRATION_CONFIRM_DATABASE)
    throw new Error('Set MIGRATION_CONFIRM_DATABASE to the exact reviewed database name.')
  const duplicates = await Promise.all([
    [User.collection.name, { email: { $toLower: '$email' } }],
    [JobSeekerProfile.collection.name, { user: '$user' }],
    [RecruiterProfile.collection.name, { user: '$user' }],
    [Job.collection.name, { slug: '$slug' }],
    [JobApplication.collection.name, { candidate: '$candidate', job: '$job' }],
    [SavedJob.collection.name, { candidate: '$candidate', job: '$job' }],
  ].map(async ([collection, identity]) => {
    const duplicateGroups = await mongoose.connection.db!.collection(String(collection)).aggregate([
      { $group: { _id: identity, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $count: 'groups' },
    ]).next()
    return [collection, duplicateGroups?.groups ?? 0] as const
  }))
  if (apply && duplicates.some(([, count]) => count))
    throw new Error('Resolve duplicate groups before applying the migration.')

  const summary = {
    mode: apply ? 'apply' : 'dry-run',
    users: await User.countDocuments(),
    emailReverificationRequired: await User.countDocuments({
      role: { $ne: 'ADMIN' },
      verifiedAt: { $ne: null },
      emailVerificationMethod: { $ne: 'OTP_V2' },
    }),
    approvalsWithEvidence: 0,
    approvalsNeedingReview: 0,
    publishedJobsRestricted: 0,
    duplicateGroups: Object.fromEntries(duplicates),
  }
  for (const model of [JobSeekerProfile, RecruiterProfile]) {
    for await (const profile of model.find({ status: 'APPROVED' }).lean().cursor()) {
      const reviewer = profile.approvedBy
      const review = !reviewer && profile.reviewedAt
        ? await ProfileReview.findOne({ target: profile.user }).sort({ createdAt: -1 }).lean()
        : null
      const gap = review && profile.reviewedAt ? +review.createdAt - +profile.reviewedAt : Infinity
      const trusted = reviewer ?? (
        review?.action === 'approve' && review.newState === 'APPROVED' && gap >= 0 && gap <= 60_000 &&
        await User.exists({ _id: review.administrator, role: 'ADMIN' }) &&
        await AuditLog.exists({
          administrator: review.administrator,
          target: profile.user,
          action: 'approve',
          newState: 'APPROVED',
          createdAt: { $gte: review.createdAt, $lte: new Date(+review.createdAt + 60_000) },
        }) ? review.administrator : null
      )
      if (trusted) summary.approvalsWithEvidence++
      else summary.approvalsNeedingReview++
      if (model === RecruiterProfile) {
        const eligible = trusted && await User.exists({
          _id: profile.user, emailVerificationMethod: 'OTP_V2', verifiedAt: { $ne: null }, accountStatus: 'ACTIVE',
        }) && await Organization.exists({ _id: profile.organization, status: 'APPROVED' })
        if (!eligible) summary.publishedJobsRestricted += await Job.countDocuments({
          recruiter: profile.user, status: 'PUBLISHED',
        })
      }
      if (!apply || profile.approvedBy) continue
      const selector = { _id: profile._id, updatedAt: profile.updatedAt, status: 'APPROVED', approvedBy: null }
      if (trusted)
        await model.updateOne(selector, { $set: { approvedBy: trusted } })
      else
        await model.updateOne(selector, { $set: {
          status: 'CHANGES_REQUESTED',
          reviewReason: 'Please check your profile and submit it for administrator review.',
        } })
    }
  }
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n')
} finally {
  await mongoose.disconnect()
}
