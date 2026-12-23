import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight, Bookmark, History,
  Phone, MapPin, Building2, GraduationCap, Languages, Sparkles,
  Bell,
  BriefcaseBusiness,
  FileCheck,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings as Gear,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import { minPasswordLength, sectionsFor } from '../../shared/fields.js'
import { Brand } from './public.js'
import { Badge, Button } from './components/ui/button.js'
import {
  Onboarding,
  Status,
  Summary,
  Upload,
  privateFile,
} from './onboarding.js'
import { AdminPage } from './admin.js'
import { Discovery } from './discover.js'
import { ApplicationWizard, Tracker } from './applications.js'
import { RecruiterMarket, MarketplaceModeration } from './recruiter-market.js'
import {
  hasNotificationLink,
  Notifications,
  useNotices,
} from './community.js'
import { MarketOverview } from './market-overview.js'
import {
  api,
  get,
  human,
  message,
  portalPath,
  type Profile,
  type User,
} from './lib.js'
const menus = {
  ADMIN: [
    ['', 'Overview'],
    ['analytics', 'Platform analytics'],
    ['hiring-analytics', 'Hiring analytics'],
    ['users', 'Account management'],
    ['audit-logs', 'Audit logs'],
    ['market-jobs', 'All jobs'],
    ['market-applications', 'Applications'],
    ['notifications', 'Notifications'],
    ['settings', 'Admin profile'],
  ],
  JOB_SEEKER: [
    ['', 'Overview'],
    ['profile', 'My profile'],
    ['find-jobs', 'Find jobs'],
    ['recommended', 'Recommended jobs'],
    ['resume', 'Resume'],
    ['settings', 'Settings'],
  ],
  JOB_POSTER: [
    ['', 'Overview'],
    ['profile', 'Company profile'],
    ['post-job', 'Post a job'],
    ['jobs', 'Manage jobs'],
    ['applicants', 'Applicants'],
    ['settings', 'Settings'],
  ],
}
function Shell({
  user,
  page,
  children,
}: {
  user: User
  page: string
  children: ReactNode
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const navigate = useNavigate()
  const cache = useQueryClient()
  const notices = useNotices(user.verified && user.role === 'ADMIN')
  const menu = menus[user.role]
  async function logout() {
    try {
      await api.post('/auth/logout')
      cache.clear()
      navigate('/login', { replace: true })
    } catch (error) {
      toast.error(message(error))
    }
  }
  return (
    <div className={'workspace ' + (collapsed ? 'collapsed' : '')}>
      <aside id="workspace-sidebar" className={'sidebar ' + (drawer ? 'open' : '')}>
        <Brand />
        <div className="workspace-label">{human(user.role)} workspace</div>
        <nav aria-label="Workspace navigation">
          {menu.map(([id, label]) => {
            const Icon =
              id === 'settings'
                ? Gear
                : id === 'notifications'
                  ? Bell
                  : id === 'profile'
                    ? UserRound
                    : id === ''
                      ? LayoutDashboard
                      : id === 'resume'
                        ? FileCheck
                        : BriefcaseBusiness
            return (
              <Link
                key={id}
                title={label}
                aria-current={page === id ? 'page' : undefined}
                className={page === id ? 'selected' : ''}
                to={'/app' + (id ? '/' + id : '')}
                onClick={() => setDrawer(false)}
              >
                <Icon size={18} />
                <span>{label}</span>
              </Link>
            )
          })}
        </nav>
        <Button className="ghost signout" onClick={() => void logout()}>
          <LogOut size={18} />
          <span>Sign out</span>
        </Button>
      </aside>
      {drawer && (
        <button
          className="overlay"
          aria-label="Close navigation"
          onClick={() => setDrawer(false)}
        />
      )}
      <div className="workspace-main">
        <header className="topbar">
          <Button
            className="ghost desktop-menu"
            aria-label="Toggle sidebar"
            aria-controls="workspace-sidebar"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <Menu size={21} />
          </Button>
          <Button
            className="ghost mobile-menu"
            aria-label="Open navigation"
            aria-controls="workspace-sidebar"
            aria-expanded={drawer}
            onClick={() => setDrawer(!drawer)}
          >
            <Menu size={21} />
          </Button>
          <div className="breadcrumb">
            Workspace <span>/</span>{' '}
            {menu.find(([id]) => id === page)?.[1] ?? 'Details'}
          </div>
          <div className="top-actions">
            {user.role === 'ADMIN' && (
              <details>
                <summary
                  aria-label={
                    notices.data?.unread
                      ? 'Notifications, ' + notices.data.unread + ' unread'
                      : 'Notifications'
                  }
                >
                  <Bell size={20} />
                  {!!notices.data?.unread && (
                    <span className="notice-count">{notices.data.unread}</span>
                  )}
                </summary>
                <div className="dropdown">
                  <strong>Notifications</strong>
                  {notices.data?.items.length ? (
                    notices.data.items
                      .slice(0, 3)
                      .map((note) => (
                        <p key={note._id}>
                          {hasNotificationLink(note.link) ? (
                            <Link to={note.link}>{note.message}</Link>
                          ) : (
                            note.message
                          )}
                        </p>
                      ))
                  ) : (
                    <p>You’re all caught up.</p>
                  )}
                  <Link to="/app/notifications">View notifications</Link>
                </div>
              </details>
            )}
            <details>
              <summary className="avatar" aria-label="Account menu">
                {user.firstName[0]}
                {user.lastName[0]}
              </summary>
              <div className="dropdown">
                <strong>
                  {user.firstName} {user.lastName}
                </strong>
                <p>{user.email}</p>
                <Link to="/app/settings">
                  {user.role === 'ADMIN' ? 'Admin profile' : 'Settings'}
                </Link>
                <Button className="ghost" onClick={() => void logout()}>
                  Sign out
                </Button>
              </div>
            </details>
          </div>
        </header>
        <main className="workspace-content" data-role={user.role}>{children}</main>
      </div>
    </div>
  )
}
function EmailSettings({ user }: { user: User }) {
  const cache = useQueryClient()
  const [address, setAddress] = useState('')
  const [pending, setPending] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      if (pending) {
        const { data } = await api.post('/auth/settings/email-change/verify', {
          email: pending,
          code: form.get('code'),
        })
        cache.setQueryData(['session'], data.data)
        setPending('')
        setAddress('')
        toast.success('Email address updated.')
      } else {
        const { data } = await api.post('/auth/settings/email-change', {
          email: address,
          password: form.get('password'),
        })
        setPending(data.data.email)
      }
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <h2>Change email address</h2>
      <p>Registered email <strong>{user.email}</strong></p>
      {pending ? (
        <>
          <p role="status">We sent a six-digit code to <strong>{pending}</strong>.</p>
          <label className="field">
            Verification code
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
            />
          </label>
        </>
      ) : (
        <>
          <label className="field">
            New email address
            <input
              type="email"
              autoComplete="email"
              maxLength={254}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              required
            />
          </label>
          <label className="field">
            Current password
            <input name="password" type="password" autoComplete="current-password" maxLength={72} required />
          </label>
        </>
      )}
      {error && <p role="alert" className="alert error">{error}</p>}
      <div className="inline">
        <Button disabled={busy}>
          {pending ? 'Verify and change email' : 'Send verification code'}
        </Button>
        {pending && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setError('')
              setPending('')
            }}
          >
            Request another code
          </Button>
        )}
      </div>
    </form>
  )
}
function Settings({ user }: { user: User }) {
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  async function action(action: string, body: unknown = {}) {
    if (
      action !== 'password' &&
      !confirm(
        action === 'deactivate'
          ? 'Deactivate your account?'
          : 'Sign out of all sessions?',
      )
    )
      return
    setBusy(true)
    try {
      await api.post('/auth/settings/' + action, body)
      cache.clear()
      navigate('/login')
      toast.success('Account updated.')
    } catch (error) {
      toast.error(message(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="stack">
      <h1>{user.role === 'ADMIN' ? 'Admin profile' : 'Settings'}</h1>
      {user.role !== 'ADMIN' && <EmailSettings user={user} />}
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault()
          void action(
            'password',
            Object.fromEntries(new FormData(e.currentTarget)),
          )
        }}
      >
        <h2>Change password</h2>
        <label className="field">
          Current password
          <input
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        <label className="field">
          New password
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={minPasswordLength}
            required
          />
        </label>
        <Button disabled={busy}>Update password</Button>
      </form>
      <section className="panel">
        <h2>Account controls</h2>
        <div className="inline">
          <Button
            className="secondary"
            disabled={busy}
            onClick={() => void action('logout-all')}
          >
            Sign out of all sessions
          </Button>
          {user.role !== 'ADMIN' && (
            <Button
              className="danger"
              disabled={busy}
              onClick={() => void action('deactivate')}
            >
              Deactivate account
            </Button>
          )}
        </div>
      </section>
    </div>
  )
}
export function Workspace({ user }: { user: User }) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const page = pathname.split('/')[2] ?? ''
  const base = '/' + portalPath(user)
  const query = useQuery({
    queryKey: ['profile', user.id],
    queryFn: () => get<Profile>(base + '/profile'),
    enabled: user.verified && user.role !== 'ADMIN',
    refetchInterval: (query) =>
      query.state.data?.status === 'PENDING_REVIEW' ? 15_000 : false,
  })
  if (!user.verified) return <Navigate replace to="/verify-email" />
  const jobViews = [
    ['', 'All jobs', BriefcaseBusiness],
    ['applications', 'Application tracker', FileCheck],
    ['saved', 'Saved jobs', Bookmark],
    ['recently-viewed', 'Recently viewed', History],
  ] as const
  const [, , , segment, next, last] = pathname.split('/')
  const seekerJobs = user.role === 'JOB_SEEKER' && page === 'find-jobs'
  const view = seekerJobs && jobViews.some(([key]) => key === segment) ? segment : ''
  const id = view ? next : segment
  const subpage = view ? last : next
  if (user.role === 'JOB_SEEKER' && page && jobViews.some(([key]) => key === page)) {
    return <Navigate replace to={pathname.replace('/app/', '/app/find-jobs/') + search} />
  }
  if (user.role === 'ADMIN' && ['job-seekers', 'job-posters', 'organizations', 'verifications', 'job-approvals'].includes(page)) {
    const params = new URLSearchParams(search)
    if (page === 'job-approvals' && id) return <Navigate replace to={'/app/market-jobs/' + id + search} />
    params.set('view', page)
    return <Navigate replace to={'/app/users' + (id && page !== 'organizations' ? '/' + id : '') + '?' + params} />
  }
  if (user.role === 'ADMIN')
    return (
      <Shell user={user} page={page}>
        {page === 'notifications' ? (
          <Notifications />
        ) : page === 'hiring-analytics' ? (
          <MarketOverview role="ADMIN" standalone />
        ) : page === 'settings' ? (
          <Settings user={user} />
        ) : ['market-jobs', 'market-applications'].includes(
            page,
          ) ? (
          <MarketplaceModeration page={page} id={id} />
        ) : ['job-reports', 'testimonials', 'platform-settings'].includes(page) ? (
          <Navigate replace to="/app" />
        ) : (
          <>
            <AdminPage page={page} id={id} />
            {!page && <MarketOverview role={user.role} />}
          </>
        )}
      </Shell>
    )
  if (page === 'notifications' || page === 'testimonials')
    return <Navigate replace to="/app" />
  if (page === 'analytics' || page === 'hiring-analytics')
    return <Navigate replace to="/app" />
  if (user.role === 'JOB_SEEKER' && page === 'job-alerts')
    return <Navigate replace to="/app" />
  if (user.role === 'JOB_POSTER' && (page === 'shortlisted' || page === 'interviews')) {
    const filters = new URLSearchParams(search)
    filters.set('status', page === 'shortlisted' ? 'SHORTLISTED' : 'INTERVIEW_SCHEDULED')
    if (page === 'interviews') filters.set('sort', 'interview')
    return <Navigate replace to={'/app/applicants?' + filters} />
  }
  const profile = query.data
  const approved = profile?.status === 'APPROVED'
  const action = user.role === 'JOB_SEEKER' ? 'apply for jobs' : 'post jobs'
  const underReview = profile?.status === 'PENDING_REVIEW'
  const rejected = profile?.status === 'REJECTED'
  const reminder = (
    <div className="alert profile-reminder" role="status">
      <span>
        {underReview
          ? `Your profile is under review. You can ${action} once it is approved.`
          : rejected
            ? `Your profile was not approved. Approval is required to ${action}.`
            : `Your profile is incomplete. Complete it and get it approved before you can ${action}.`}
      </span>
      <Link to={underReview || rejected ? '/app/verification' : '/app/profile'}>
        {underReview || rejected ? 'View review status' : 'Complete profile'}
      </Link>
    </div>
  )
  const reload = () => query.refetch()
  let content: ReactNode
  if (page === 'settings') content = <Settings user={user} />
  else if (query.isPending)
    content = <div className="skeleton loading" aria-label="Loading profile" />
  else if (!profile)
    content = (
      <div className="panel">
        <p role="alert">{message(query.error)}</p>
        <Button onClick={() => void reload()}>Retry</Button>
      </div>
    )
  else if (
    page === 'verification' ||
    (page === 'profile' && (underReview || rejected))
  )
    content = <Status profile={profile} reload={reload} />
  else if (page === 'profile')
    content = (
      <Onboarding
        user={user}
        profile={profile}
        reload={reload}
        onDone={() => navigate('/app')}
      />
    )
  else if (page === 'get-started' && !approved)
    content = (
      <section className="panel stack" aria-labelledby="profile-incomplete">
        <h1>Welcome, {user.firstName}</h1>
        <p id="profile-incomplete" className="alert" role="status">
          Your profile is incomplete. Complete it and submit it for review to
          {action}.
        </p>
        <progress
          value={profile.completion}
          max={100}
          aria-label="Profile completion"
        />
        <div className="inline">
          <Link className="button" to="/app/profile">
            Complete profile
          </Link>
          <Link className="button secondary" to="/app">
            Skip for now
          </Link>
        </div>
      </section>
    )
  else if (page === 'get-started') content = <Navigate replace to="/app" />
  else if (
    !approved &&
    ((user.role === 'JOB_SEEKER' &&
      ['find-jobs', 'recommended'].includes(page) &&
      id && subpage === 'apply') ||
      (user.role === 'JOB_POSTER' && page === 'post-job'))
  )
    content = (
      <section className="panel stack">
        <h1>{user.role === 'JOB_SEEKER' ? 'Apply for a job' : 'Post a job'}</h1>
        <Link to={user.role === 'JOB_SEEKER' ? '/app/find-jobs/' + id : '/app/jobs'}>
          {user.role === 'JOB_SEEKER' ? 'Back to job details' : 'Back to manage jobs'}
        </Link>
      </section>
    )
  else if (page === 'resume' && user.role === 'JOB_SEEKER')
    content = (
      <div className="panel">
        <h1>Your resume</h1>
        <Upload
          path={base + '/resume'}
          kind="resume"
          assets={profile.assets}
          reload={reload}
        />
      </div>
    )
  else if (
    user.role === 'JOB_SEEKER' &&
    ['find-jobs', 'recommended'].includes(page)
  )
    content = id && subpage === 'apply' ? (
      <ApplicationWizard id={id} />
    ) : (
      <div className="stack">
        {seekerJobs && (
          <nav className="job-views" aria-label="Find jobs">
            {jobViews.map(([key, label, Icon]) => (
              <Link key={key} to={'/app/find-jobs' + (key ? '/' + key : '')}
                aria-current={view === key ? 'page' : undefined}>
                <Icon size={17} aria-hidden />{label}
              </Link>
            ))}
          </nav>
        )}
        {view === 'applications' ? (
          <Tracker role="candidate" id={id} />
        ) : (
          <Discovery key={view || page} page={view || page} id={id} canApply={approved} />
        )}
      </div>
    )
  else if (
    user.role === 'JOB_POSTER' &&
    ['post-job', 'jobs', 'applicants'].includes(page)
  )
    content = <RecruiterMarket page={page} id={id} subpage={subpage} />
  else if (page)
    content = (
      <div className="panel status-page">
        <span className="icon-box">
          <BriefcaseBusiness />
        </span>
        <h1>
          {menus[user.role].find(([id]) => id === page)?.[1] ??
            'Page unavailable'}
        </h1>
        <p>This feature is planned for a later release.</p>
        <Link to="/app">Back to overview</Link>
      </div>
    )
  else {
    const isSeeker = user.role === 'JOB_SEEKER'
    const resume = profile.assets.find((a) => a.kind === 'resume')
    content = (
      <div className="stack">
        <div className="row dashboard-heading">
          <div>
            <p className="eyebrow">OVERVIEW</p>
            <h1>Welcome, {user.firstName}</h1>
            <p>
              Manage your {isSeeker ? 'career' : 'company'} profile and account.
            </p>
          </div>
          <Link className="button" to="/app/profile">
            Edit {isSeeker ? 'profile' : 'company profile'}{' '}
            <ArrowRight size={17} />
          </Link>
        </div>
        <div className="three-col">
          <article className="panel">
            <span className="icon-box">
              <ShieldCheck />
            </span>
            <h3>Verification</h3>
            <Badge status={profile.status} />
          </article>
          <article className="panel">
            <span className="icon-box">
              <UserRound />
            </span>
            <h3>Profile completion</h3>
            <progress value={profile.completion} max={100} />
            <p>{profile.completion}% complete</p>
          </article>
          <article className="panel">
            <span className="icon-box">
              <FileCheck />
            </span>
            <h3>{isSeeker ? 'Resume' : 'Supporting documents'}</h3>
            {resume ? (
              <Button
                className="secondary"
                onClick={() => void privateFile(base + '/resume', resume)}
              >
                {resume.name}
              </Button>
            ) : (
              <p>
                {isSeeker
                  ? 'No resume uploaded'
                  : profile.assets.filter((asset) => asset.kind === 'document')
                      .length + ' files submitted'}
              </p>
            )}
          </article>
        </div>
        <MarketOverview role={user.role} canApply={approved} />
        <div className="two-col">
          {(isSeeker ? ['personal'] : ['recruiter', 'organization']).map(
            (id) => {
              const section = sectionsFor(user.role).find(
                (step) => step.id === id,
              )!
              if (isSeeker) {
                const values = profile.sections[id] ?? {}
                const icons = new Map([
                  ['phone', Phone], ['state', MapPin], ['city', Building2],
                  ['skills', Sparkles], ['qualification', GraduationCap],
                  ['languages', Languages], ['workExperience', BriefcaseBusiness],
                ])
                return (
                  <section className="panel personal-info" key={id}>
                    <h2><UserRound aria-hidden />{section.title}</h2>
                    <dl>
                      {section.fields.map(({ key, label, kind }) => {
                        const value = values[key]
                        if (!String(value ?? '').trim()) return null
                        const Icon = icons.get(key) ?? UserRound
                        return (
                          <div key={key} className={kind === 'textarea' ? 'span' : undefined}>
                            <dt><Icon size={16} aria-hidden />{label}</dt>
                            <dd>{Array.isArray(value)
                              ? value.map((item, index) => <span key={index}>{String(item)}</span>)
                              : String(value)}</dd>
                          </div>
                        )
                      })}
                    </dl>
                    {!Object.keys(values).length && <p className="muted">No details saved.</p>}
                  </section>
                )
              }
              return (
                <section className="panel" key={id}>
                  <h2>{section.title}</h2>
                  <Summary
                    fields={section.fields}
                    values={profile.sections[id] ?? {}}
                  />
                </section>
              )
            },
          )}
        </div>
      </div>
    )
  }
  return (
    <Shell user={user} page={page}>
      {profile && !approved && !['profile', 'verification', 'get-started'].includes(page)
        ? reminder
        : null}
      {content}
    </Shell>
  )
}

