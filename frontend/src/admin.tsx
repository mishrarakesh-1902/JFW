import { AdminJobs } from './recruiter-market.js'
import { ArrowRight, ChevronDown, Users, UserRound, BriefcaseBusiness, Clock, ClipboardCheck, Building2, BadgeCheck, CircleCheck, CircleX, UserX } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { sectionsFor } from '../../shared/fields.js'
import { api, get, human, message, type Profile, type User } from './lib.js'
import { Badge, Button } from './components/ui/button.js'
import { privateFile, Summary } from './onboarding.js'
import { useFilters } from './market-ui.js'
import { PlatformAnalytics } from './platform-analytics.js'
type Item = User & { status: string; createdAt: string }
type Audit = {
  _id: string
  administratorName?: string
  targetName?: string
  targetRole?: string
  administrator: string
  target: string
  action: string
  previousState: string
  newState: string
  reason?: string
  internalNotes?: string
  createdAt: string
}
type Totals = {
  total: number
  seekers: number
  posters: number
  pending: number
  pendingSeekers: number
  pendingRecruiters: number
  verifiedCompanies: number
  approved: number
  rejected: number
  suspended: number
  recent: User[]
  activity: Audit[]
}
const titles: Record<string, string> = {
  verifications: 'Pending verifications',
  'audit-logs': 'Audit logs',
}
const accountViews = [
  ['users', 'All accounts'],
  ['job-seekers', 'Job seekers'],
  ['job-posters', 'Job posters'],
  ['organizations', 'Companies'],
  ['verifications', 'Pending verifications'],
  ['job-approvals', 'Job approvals'],
] as const
const actions = [
  'approve',
  'reject',
  'request-changes',
  'suspend',
  'reactivate',
]
function AuditTable({ items }: { items: Audit[] }) {
  const [expanded, setExpanded] = useState<string>()
  if (!items.length) return <p>No activity recorded yet.</p>
  return (
    <div className="table-scroll audit-scroll" role="region" aria-label="Audit log table" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {['Date and time', 'Action', 'Account', 'Administrator', 'Status change', 'Details'].map(title => (
              <th scope="col" key={title}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map(item => {
            const open = expanded === item._id
            const date = new Date(item.createdAt)
            const action = human(item.action.replaceAll('-', '_'))
            const account = item.targetName || item.target || 'Unavailable'
            return (
              <Fragment key={item._id}>
                <tr className={open ? 'audit-open' : undefined}>
                  <td>
                    <time dateTime={item.createdAt}>
                      {date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                      <small>{date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</small>
                    </time>
                  </td>
                  <td><strong>{action}</strong></td>
                  <td>
                    {item.target && item.targetRole !== 'ADMIN'
                      ? <Link to={'/app/users/' + item.target}>{account}</Link>
                      : account}
                    {item.targetRole && <small>{human(item.targetRole)}</small>}
                  </td>
                  <td>{item.administratorName || item.administrator || 'Unavailable'}</td>
                  <td>
                    <div className="audit-transition">
                      {item.previousState ? human(item.previousState) : 'Unknown'}
                      <ArrowRight size={15} aria-label="to" />
                      {item.newState ? <Badge status={item.newState} /> : 'Unknown'}
                    </div>
                  </td>
                  <td>
                    <button type="button" className="audit-toggle" aria-expanded={open}
                      aria-label={(open ? 'Hide' : 'Show') + ' details for ' + action + ' for ' + account}
                      onClick={() => setExpanded(open ? undefined : item._id)}>
                      <ChevronDown size={18} aria-hidden />
                    </button>
                  </td>
                </tr>
                {open && (
                  <tr className="audit-details">
                    <td colSpan={6}>
                      <dl>
                        <div><dt>Reason</dt><dd>{item.reason || 'No reason recorded'}</dd></div>
                        <div><dt>Recorded at</dt><dd>{date.toLocaleString()}</dd></div>
                        <div><dt>Administrator ID</dt><dd>{item.administrator}</dd></div>
                        <div><dt>Account ID</dt><dd>{item.target}</dd></div>
                        <div><dt>Audit ID</dt><dd>{item._id}</dd></div>
                      </dl>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
function Organizations() {
  const { params, set, apply } = useFilters()
  const page = Number(params.get('page') ?? 1)
  const filters = new URLSearchParams(params)
  filters.delete('view')
  const returnTo = '/app/users?' + params
  const result = useQuery({
    queryKey: ['admin', 'organizations', filters.toString()],
    queryFn: () => get<{ total: number; items: { id: string; name?: string; status: string; createdAt: string; owner?: string }[] }>(
      '/admin/organizations?' + filters,
    ),
  })
  const turn = (page: number) => {
    const next = new URLSearchParams(params)
    next.set('page', String(page))
    set(next)
  }
  return (
    <section className="stack">
      <form className="panel filters" onSubmit={apply} key={filters.toString()}>
        <input type="hidden" name="view" value="organizations" />
        <label className="field">Company name <input name="search" maxLength={120} defaultValue={params.get('search') ?? ''} /></label>
        <label className="field">Review status
          <select name="status" defaultValue={params.get('status') ?? ''}>
            <option value="">All statuses</option>
            {['PENDING_REVIEW', 'APPROVED', 'DRAFT', 'CHANGES_REQUESTED', 'REJECTED'].map((status) => (
              <option key={status} value={status}>{human(status)}</option>
            ))}
          </select>
        </label>
        <Button>Search</Button>
      </form>
      {result.isPending && <div className="skeleton loading" aria-label="Loading companies" />}
      {result.error && <p role="alert">{message(result.error)}</p>}
      {result.data && (
        <div className="panel">
          {result.data.items.length ? result.data.items.map((company) => (
            <div className="list-row" key={company.id}>
              <span>
                {company.owner ? <Link to={'/app/users/' + company.owner} state={{ returnTo }}>{company.name || 'Unnamed company'}</Link> : company.name || 'Unnamed company'}
                <small> ? {new Date(company.createdAt).toLocaleDateString()}</small>
              </span>
              <Badge status={company.status} />
            </div>
          )) : <p>No companies match these filters.</p>}
          <div className="form-actions">
            <Button variant="secondary" onClick={() => turn(page - 1)} disabled={page <= 1}>Previous</Button>
            <Button variant="secondary" onClick={() => turn(page + 1)} disabled={page * 20 >= result.data.total}>Next</Button>
          </div>
        </div>
      )}
    </section>
  )
}

export function AdminPage({ page, id }: { page: string; id?: string }) {
  if (page === 'analytics') return <PlatformAnalytics />
  if (id) return <AdminUser id={id} />
  if (page === 'users') return <AccountManagement />
  if (page in titles) return <AdminList key={page} page={page} />
  return <Overview />
}
function AccountManagement() {
  const [params, setParams] = useSearchParams()
  const view = accountViews.find(([value]) => value === params.get('view'))?.[0] ?? 'users'
  return (
    <section className="stack">
      <h1>Account management</h1>
      <div className="inline market-tabs" role="group" aria-label="Account management views">
        {accountViews.map(([value, title]) => (
          <Button
            key={value}
            aria-pressed={view === value}
            variant={view === value ? 'primary' : 'secondary'}
            onClick={() => {
              if (view !== value) setParams(value === 'users' ? {} : { view: value })
            }}
          >
            {title}
          </Button>
        ))}
      </div>
      {view === 'job-approvals' ? <AdminJobs pending /> :
        view === 'organizations' ? <Organizations /> : <AdminList key={view} page={view} />}
    </section>
  )
}
function Overview() {
  const query = useQuery({
    queryKey: ['admin', 'dashboard'],
    queryFn: () => get<Totals>('/admin/dashboard'),
  })
  const data = query.data
  if (!data)
    return (
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
    )
  return (
    <div className="stack">
      <h1>Admin overview</h1>
      <div className="stats">
        {(
          [
            ['total', 'Registered users', Users],
            ['seekers', 'Job seekers', UserRound],
            ['posters', 'Job posters', BriefcaseBusiness],
            ['pending', 'Pending approvals', Clock],
            ['pendingSeekers', 'Candidate reviews', ClipboardCheck],
            ['pendingRecruiters', 'Recruiter reviews', Building2],
            ['verifiedCompanies', 'Verified companies', BadgeCheck],
            ['approved', 'Approved profiles', CircleCheck],
            ['rejected', 'Rejected profiles', CircleX],
            ['suspended', 'Suspended accounts', UserX],
          ] as const
        ).map(([key, label, Icon]) => (
          <article className="panel" key={key}>
            <Icon size={18} aria-hidden />
            <p>{label}</p>
            <strong>{data[key]}</strong>
          </article>
        ))}
      </div>
      <section className="panel">
        <div className="row">
          <h2>Recent registrations</h2>
          <Link to="/app/users">View accounts</Link>
        </div>
        {data.recent.length ? (
          data.recent.map((user) => (
            <div className="list-row registration" key={user.id}>
              <span className="hiring-avatar" aria-hidden>{user.firstName?.[0]}{user.lastName?.[0]}</span>
              <Link to={'/app/users/' + user.id}>
                {user.firstName} {user.lastName}
              </Link>
              <span>{human(user.role)}</span>
            </div>
          ))
        ) : (
          <p>No registrations yet.</p>
        )}
      </section>
      <section className="panel">
        <h2>Recent verification activity</h2>
        <AuditTable items={data.activity} />
      </section>
    </div>
  )
}
function QueryState({
  pending,
  error,
  retry,
}: {
  pending: boolean
  error: unknown
  retry: () => void
}) {
  return pending ? (
    <div className="skeleton loading" aria-label="Loading" />
  ) : (
    <div className="panel">
      <p role="alert">{message(error)}</p>
      <Button onClick={retry}>Retry</Button>
    </div>
  )
}
function AdminList({ page }: { page: string }) {
  const { params, set, apply } = useFilters()
  const number = Number(params.get('page') ?? 1)
  const audit = page === 'audit-logs'
  const account = ['users', 'job-seekers', 'job-posters', 'verifications'].includes(page)
  const filters = new URLSearchParams(params)
  filters.delete('view')
  filters.delete('page')
  const filter = filters.toString()
  const returnTo = account && params.size ? '/app/users?' + params : '/app/users'
  const query = useQuery({
    queryKey: ['admin', page, number, filter],
    queryFn: () =>
      get<{ items: (Item | Audit)[]; total: number; page: number }>(
        '/admin/' + page + '?page=' + number + (filter ? '&' + filter : ''),
      ),
  })
  const turn = (page: number) => {
    const next = new URLSearchParams(params)
    next.set('page', String(page))
    set(next)
  }
  return (
    <div className="stack">
      <div className="row">
        {!account && <h1>{titles[page]}</h1>}
        {!audit && (
          <Button variant="secondary" onClick={() => void privateFile(
            '/admin/' + page + '?format=csv' + (filter ? '&' + filter : ''),
            { id: 'account-status-export', name: 'account-statuses.csv', kind: 'export', size: 0, mime: 'text/csv' },
          )}>Export account statuses</Button>
        )}
      </div>
      {!audit && (
        <form className="panel filters" key={filter} onSubmit={apply}>
          {account && page !== 'users' && <input type="hidden" name="view" value={page} />}
          <label className="field">
            Search
            <input name="search" placeholder="Name or email" defaultValue={params.get('search') ?? ''} />
          </label>
          {page !== 'verifications' && (
            <label className="field">
              Status
              <select name="status" defaultValue={params.get('status') ?? ''}>
                <option value="">Any status</option>
                {[
                  'ACTIVE',
                  'DRAFT',
                  'PENDING_REVIEW',
                  'APPROVED',
                  'CHANGES_REQUESTED',
                  'REJECTED',
                  'SUSPENDED',
                  'DEACTIVATED',
                ].map((key) => (
                  <option value={key} key={key}>
                    {human(key)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            Registered from
            <input type="date" name="from" defaultValue={params.get('from') ?? ''} />
          </label>
          <label className="field">
            Registered to
            <input type="date" name="to" defaultValue={params.get('to') ?? ''} />
          </label>
          <label className="field">
            Sort
            <select name="sort" defaultValue={params.get('sort') ?? 'newest'}>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="name">Name</option>
            </select>
          </label>
          <Button>Apply</Button>
        </form>
      )}
      {!query.data ? (
        <QueryState
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      ) : (
        <section className="panel">
          {audit ? (
            <AuditTable items={query.data.items as Audit[]} />
          ) : query.data.items.length ? (
            <div className="table-scroll" role="region" aria-label="Accounts table" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Profile</th>
                    <th>Account</th>
                    <th>Registered</th>
                  </tr>
                </thead>
                <tbody>
                  {(query.data.items as Item[]).map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link to={'/app/users/' + item.id} state={{ returnTo }}>
                          {item.firstName} {item.lastName}
                        </Link>
                        <small>{item.email}</small>
                      </td>
                      <td>{human(item.role)}</td>
                      <td>
                        <Badge status={item.status || 'NOT_STARTED'} />
                      </td>
                      <td>
                        <Badge status={item.accountStatus} />
                      </td>
                      <td>{new Date(item.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No matching accounts.</p>
          )}
          <div className="row">
            <small>
              {audit && query.data.total > 0 && (
                <span>Showing {(number - 1) * 20 + 1}&ndash;{Math.min(number * 20, query.data.total)} of {query.data.total} entries &middot; </span>
              )}
              Page {number} of {Math.max(1, Math.ceil(query.data.total / 20))}
            </small>
            <div className="inline">
              <Button
                className="secondary"
                disabled={number === 1}
                onClick={() => turn(number - 1)}
              >
                Previous
              </Button>
              <Button
                className="secondary"
                disabled={number * 20 >= query.data.total}
                onClick={() => turn(number + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
function AdminUser({ id }: { id: string }) {
  const { state, search } = useLocation()
  const query = useQuery({
    queryKey: ['admin', 'user', id],
    queryFn: () => get<{ user: User & { createdAt?: string }; profile: Profile }>('/admin/users/' + id),
  })
  const cache = useQueryClient()
  const [action, setAction] = useState('')
  const [busy, setBusy] = useState(false)
  if (!query.data)
    return (
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
    )
  const { user, profile } = query.data
  return (
    <div className="stack">
      <Link to={state?.returnTo ?? '/app/users' + search}>Back to accounts</Link>
      <div className="panel">
        <div className="row">
          <div>
            <h1>
              {user.firstName} {user.lastName}
            </h1>
            <p>
              {user.email} · {human(user.role)}
            </p>
          </div>
          <Badge status={profile.status} />
        </div>
        {user.personalEmail && (
          <p className="alert">
            Personal email address. Confirm the recruiter’s authorization during
            review.
          </p>
        )}
        <p>{user.verified ? 'Email verified' : 'Email verification pending'}
          {user.createdAt && ' ? Registered ' + new Date(user.createdAt).toLocaleDateString()}
          {profile.submittedAt && ' ? Submitted ' + new Date(profile.submittedAt).toLocaleDateString()}
        </p>
        <div className="inline">
          {actions
            .filter((method) =>
              method === 'suspend'
                ? user.accountStatus === 'ACTIVE'
                : method === 'reactivate'
                  ? user.accountStatus === 'SUSPENDED'
                  : profile.status === 'PENDING_REVIEW',
            )
            .map((method) => (
              <Button
                key={method}
                className={method === 'approve' ? '' : 'secondary'}
                onClick={() => setAction(method)}
              >
                {human(method.replaceAll('-', '_'))}
              </Button>
            ))}
        </div>
      </div>
      <section className="panel">
        <h2>Uploaded files</h2>
        {profile.assets.length ? (
          profile.assets.map((asset) => (
            <div className="list-row" key={asset.id}>
              <span>
                {asset.name} · {asset.kind}
              </span>
              <Button
                className="secondary"
                onClick={() =>
                  void privateFile(
                    '/admin/users/' + id + '/assets/' + asset.id,
                    asset,
                    asset.mime === 'application/pdf' ||
                      asset.mime?.startsWith('image/'),
                  )
                }
              >
                Open file
              </Button>
            </div>
          ))
        ) : (
          <p>No files uploaded.</p>
        )}
      </section>
      <div className={user.role === 'JOB_SEEKER' ? 'stack' : 'two-col'}>
        {sectionsFor(user.role).filter(section => section.fields.length > 0).map((section) => (
          <section className="panel" key={section.id}>
            <h2>{section.title}</h2>
            <Summary
              fields={section.fields}
              values={profile.sections[section.id] ?? {}}
            />
          </section>
        ))}
      </div>
      {action && (
        <dialog
          ref={(node) => {
            if (node && !node.open) node.showModal()
          }}
          onCancel={(event) => {
            event.preventDefault()
            if (!busy) setAction('')
          }}
          className="dialog"
          aria-labelledby="decision-title"
        >
          <form
            onSubmit={async (event) => {
              event.preventDefault()
              const fields = new FormData(event.currentTarget)
              const reason = fields.get('reason')
              setBusy(true)
              try {
                await api.post('/admin/users/' + id + '/' + action, { reason, revision: profile.updatedAt })
                await cache.invalidateQueries({ queryKey: ['admin'] })
                toast.success('Action recorded.')
                setAction('')
              } catch (error) {
                toast.error(message(error))
              } finally {
                setBusy(false)
              }
            }}
          >
            <h2 id="decision-title">
              {human(action.replaceAll('-', '_'))} account
            </h2>
            <label className="field">
              Reason
              <textarea
                name="reason"
                required={['reject', 'request-changes', 'suspend'].includes(
                  action,
                )}
                maxLength={1000}
              />
            </label>
            <div className="form-actions">
              <Button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setAction('')}
              >
                Cancel
              </Button>
              <Button disabled={busy}>Confirm</Button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  )
}
