import { Job, JobApplication, SavedJob } from './market-models.js'
import { UploadedAsset } from './models.js'
import { removeAsset } from './assets.js'
import { log } from './core.js'
import {
  availability,
  deliverMarketEmail,
  event,
  notify,
  queueJobAlerts,
  visibleFilter,
  withJob,
} from './market-service.js'
export function runMarketplaceMaintenance() {
  let running = false
  async function tick() {
    if (running) return
    running = true
    try {
      await deliverMarketEmail()
      for (const job of await Job.find({
        ...(await visibleFilter()),
        alertsQueuedAt: { $exists: false },
      })
        .sort({ publishedAt: 1 })
        .limit(5))
        await withJob(job.id, async () => {
          const pending = await Job.findOne({
            _id: job.id,
            alertsQueuedAt: { $exists: false },
            ...availability(),
          })
          if (pending) await queueJobAlerts(pending)
        })
      for (const job of await Job.find({
        status: { $in: ['PUBLISHED', 'PAUSED'] },
        deadline: { $lte: new Date() },
      }).limit(20))
        await withJob(job.id, async () => {
          const changed = await Job.updateOne(
            {
              _id: job.id,
              status: { $in: ['PUBLISHED', 'PAUSED'] },
              deadline: { $lte: new Date() },
            },
            { $set: { status: 'EXPIRED' } },
          )
          if (changed.modifiedCount)
            for await (const row of JobApplication.find({
              job: job.id,
              submittedAt: { $exists: true },
            }).cursor())
              await event(
                row.id,
                'JOB_EXPIRED',
                String(job.recruiter),
                'SYSTEM',
                'This job reached its application deadline.',
              )
        })
      const upcoming = new Date(Date.now() + 3 * 86400000)
      const reminders = await SavedJob.aggregate([
        { $sort: { _id: 1 } },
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
          $match: {
            $or: [
              {
                'job.status': {
                  $in: ['CLOSED', 'PAUSED', 'EXPIRED', 'REJECTED', 'ARCHIVED'],
                },
              },
              { 'job.deadline': { $lte: upcoming } },
            ],
          },
        },
        {
          $lookup: {
            from: 'notifications',
            let: {
              candidate: '$candidate',
              job: '$job._id',
              kind: {
                $cond: [
                  { $eq: ['$job.status', 'PUBLISHED'] },
                  'deadline',
                  'unavailable',
                ],
              },
            },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $eq: [
                      '$key',
                      {
                        $concat: [
                          'saved:',
                          { $toString: '$$candidate' },
                          ':',
                          { $toString: '$$job' },
                          ':',
                          '$$kind',
                        ],
                      },
                    ],
                  },
                },
              },
              { $limit: 1 },
            ],
            as: 'notice',
          },
        },
        { $match: { notice: { $size: 0 } } },
        { $limit: 25 },
      ])
      for (const entry of reminders) {
        const type =
          entry.job.status === 'PUBLISHED' ? 'deadline' : 'unavailable'
        const prefix =
          type === 'deadline'
            ? 'Application deadline approaching: '
            : 'Saved job unavailable: '
        await notify(
          String(entry.candidate),
          prefix + entry.job.title,
          '/app/find-jobs/' + entry.job._id,
          'saved:' + entry.candidate + ':' + entry.job._id + ':' + type,
        )
      }
      const old = new Date(Date.now() - 35 * 86400000)
      for await (const asset of UploadedAsset.find({
        kind: { $in: ['application-resume', 'submitted-resume'] },
        createdAt: { $lt: old },
      })
        .sort({ createdAt: 1 })
        .cursor()) {
        if (
          !(await JobApplication.exists({
            $or: [
              { resume: asset._id },
              { status: 'DRAFT', 'input.resume': asset.id },
            ],
          }))
        )
          await removeAsset(asset)
      }
    } catch (error) {
      log.error(
        {
          name: error instanceof Error ? error.name : undefined,
          code: Reflect.get(Object(error), 'code'),
        },
        'Marketplace maintenance failed',
      )
    } finally {
      running = false
    }
  }
  const timer = setInterval(
    () => void tick(),
    Number(process.env.MARKET_WORKER_INTERVAL_MS ?? 60000),
  )
  timer.unref()
  return () => clearInterval(timer)
}
