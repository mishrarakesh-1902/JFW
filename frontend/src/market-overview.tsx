import { Link } from 'react-router-dom'
import { Stats, candidateStats } from './applications.js'
import { recruiterStats } from './recruiter-market.js'
import {
  JobCard,
  date,
  datetime,
  label,
  useMarket,
  type Job,
  type Page,
} from './market-ui.js'
type ApplicationPreview = {
  _id: string
  reference: string
  status: string
  jobSnapshot?: Job
  interview?: { at: string; mode: string }
}
export function MarketOverview({
  role,
  canApply = false,
  standalone = false,
}: {
  role: string
  canApply?: boolean
  standalone?: boolean
}) {
  const candidate = role === 'JOB_SEEKER',
    admin = role === 'ADMIN'
  const stats = useMarket<Record<string, number>>(
    admin
      ? '/admin/jobs/stats'
      : candidate
        ? '/applications/stats'
        : '/recruiter/jobs/stats',
    true,
    true,
  )
  const recommended = useMarket<Page<Job>>('/jobs/recommended', candidate)
  const saved = useMarket<Page<Job>>('/saved-jobs', candidate)
  const viewed = useMarket<Page<Job>>('/recently-viewed-jobs', candidate)
  const applications = useMarket<Page<ApplicationPreview>>(
    '/applications',
    candidate,
    true,
  )
  const interviews = useMarket<Page<ApplicationPreview>>(
    '/applications?status=INTERVIEW_SCHEDULED&sort=interview',
    candidate,
    true,
  )
  const collections = [
    ['Recommended jobs', recommended.data?.items, '/app/recommended'],
    ['Recently saved', saved.data?.items, '/app/find-jobs/saved'],
    ['Recently viewed', viewed.data?.items, '/app/find-jobs/recently-viewed'],
  ] as const
  const items: [string, string][] = admin
    ? [
        ...recruiterStats,
        ['pending', 'Pending jobs'],
        ['active', 'Active applications'],
        ['offers', 'Offers'],
      ]
    : candidate
      ? [
          ...candidateStats.filter(
            ([key]) => !['underReview', 'unsuccessful'].includes(key),
          ),
          ['saved', 'Saved jobs'],
        ]
      : recruiterStats
  return (
    <section className="stack">
      {standalone ? (
        <h1>Hiring analytics</h1>
      ) : (
        <h2>
          {admin
            ? 'Marketplace activity'
            : candidate
              ? 'Your job search'
              : 'Hiring activity'}
        </h2>
      )}
      <Stats stats={stats.data} items={items} />
      {candidate ? (
        <>
          <div className="two-col">
            {(
              [
                [
                  'Recent applications',
                  applications.data?.items,
                  '/app/find-jobs/applications',
                ],
                [
                  'Upcoming interviews',
                  interviews.data?.items,
                  '/app/find-jobs/applications?status=INTERVIEW_SCHEDULED&sort=interview',
                ],
              ] as const
            ).map(([title, rows, href]) => (
              <article className="panel" key={title}>
                <div className="row">
                  <h3>{title}</h3>
                  <Link to={href}>View all</Link>
                </div>
                {rows?.length ? (
                  rows.slice(0, 3).map((row) => (
                    <div className="list-row" key={row._id}>
                      <Link
                        to={
                          row.status === 'DRAFT'
                            ? '/app/find-jobs/' +
                              row.jobSnapshot?._id +
                              '/apply'
                            : '/app/find-jobs/applications/' + row._id
                        }
                      >
                        {row.jobSnapshot?.title ?? row.reference}
                      </Link>
                      <small>
                        {row.interview
                          ? datetime(row.interview.at)
                          : label(row.status)}
                      </small>
                    </div>
                  ))
                ) : (
                  <p>No activity yet.</p>
                )}
              </article>
            ))}
          </div>
          {collections.map(([title, rows, href]) => (
            <section className="stack" key={title}>
              <div className="row">
                <h3>{title}</h3>
                <Link to={href}>View all</Link>
              </div>
              {rows?.length ? (
                <div className="three-col">
                  {rows.slice(0, 3).map((job) => (
                    <JobCard key={job._id} job={job} canApply={canApply} />
                  ))}
                </div>
              ) : (
                <p className="panel">
                  No jobs to show yet.{' '}
                  <Link to="/app/find-jobs">Explore jobs</Link>
                </p>
              )}
            </section>
          ))}
          {recommended.data?.items.length ? (
            <section className="panel">
              <div className="row">
                <h3>Recently published matches</h3>
                <Link to="/app/recommended?sort=recent">View all</Link>
              </div>
              {[...recommended.data.items]
                .sort((a, b) =>
                  String(b.publishedAt).localeCompare(String(a.publishedAt)),
                )
                .slice(0, 3)
                .map((job) => (
                  <div className="list-row" key={job._id}>
                    <Link to={'/app/find-jobs/' + job._id}>{job.title}</Link>
                    <small>{date(job.publishedAt)}</small>
                  </div>
                ))}
            </section>
          ) : null}
        </>
      ) : (
        <div className="inline">
          <Link
            className="button secondary"
            to={admin ? '/app/market-jobs' : '/app/jobs'}
          >
            View jobs
          </Link>
          <Link
            className="button secondary"
            to={admin ? '/app/market-applications' : '/app/applicants'}
          >
            View applications
          </Link>
        </div>
      )}
    </section>
  )
}
