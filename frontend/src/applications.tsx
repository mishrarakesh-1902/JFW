import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { CheckCircle2, Download, FileText, BriefcaseBusiness, MapPin, CalendarDays, ArrowRight, Clock } from 'lucide-react'
import { toast } from 'sonner'
import {
  activeStages,
  employment,
  modes,
  stages,
  type ApplicationInput,
  type interviewInput,
  type Offer,
} from '../../shared/marketplace.js'
import type { z } from 'zod'
import { api, message, type Asset } from './lib.js'
import { privateFile } from './onboarding.js'
import { Button, Badge } from './components/ui/button.js'
import { ChoiceInput } from './choice-input.js'
import { locations, timeZones } from './form-options.js'
import {
  Async,
  Heading,
  Input,
  Pager,
  Select,
  Text,
  date,
  datetime,
  interviewInstant,
  label,
  localDateTime,
  todayAtMidnight,
  useChange,
  useFilters,
  useMarket,
  type Job,
  type Page,
} from './market-ui.js'
type Person = {
  name?: string
  email?: string
  phone?: string
  location?: string
  headline?: string
  designation?: string
  experience?: number
  careerStatus?: string
  skills?: string[]
  qualification?: string[]
  expectedSalary?: { minimum?: number; currency?: string; period?: string }
  notice?: string
  availability?: string
}
type Wizard = {
  submitted?: string
  job: Job
  draft?: ApplicationInput
  updatedAt?: string
  changed: boolean
  person: Person
  resume?: Asset
  profileResume?: Asset
}
type Timeline = {
  _id: string
  type: string
  message: string
  next?: string
  createdAt: string
}
type Application = {
  _id: string
  reference: string
  status: string
  job: string
  jobSnapshot: Job
  candidateSnapshot?: Person
  submittedAt?: string
  updatedAt?: string
  archivedAt?: string
  input?: ApplicationInput
  resume?: Asset
  timeline?: Timeline[]
  interview?: z.infer<typeof interviewInput>
  offer?: Offer
}
const steps = [
  'Personal information',
  'Professional information',
  'Resume',
  'Cover letter',
  'Review and submit',
]
export function ApplicationWizard({ id }: { id: string }) {
  const query = useMarket<Wizard>('/jobs/' + id + '/application')
  return (
    <Async pending={query.isPending} error={query.error}>
      {query.data?.submitted ? (
        <Success id={query.data.submitted} />
      ) : (
        query.data && <WizardForm data={query.data} key={id} />
      )}
    </Async>
  )
}
function Success({ id, reference }: { id: string; reference?: string }) {
  return (
    <div className="panel status-page">
      <span className="icon-box">
        <CheckCircle2 />
      </span>
      <h1>Application submitted</h1>
      <p>
        {reference ? 'Reference ' + reference + '. ' : ''}Follow your progress
        in the Application Tracker.
      </p>
      <div className="inline centered">
        <Link className="button" to={'/app/find-jobs/applications/' + id}>
          View application
        </Link>
        <Link className="button secondary" to="/app/find-jobs">
          Continue exploring jobs
        </Link>
      </div>
    </div>
  )
}
function WizardForm({ data }: { data: Wizard }) {
  const { job, person } = data
  const path = '/jobs/' + job._id
  const navigate = useNavigate(),
    change = useChange()
  const [step, setStep] = useState(0),
    [resume, setResume] = useState(data.resume),
    [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ id: string; reference: string }>()
  const [input, setInput] = useState<ApplicationInput>({
    name: person.name,
    phone: person.phone,
    location: person.location,
    headline: person.headline,
    cover: '',
    answers: [],
    consent: false,
    ...data.draft,
    revision: job.revision,
    ...(data.changed && { answers: [], consent: false }),
  })
  const [saved, setSaved] = useState(data.updatedAt),
    [draftError, setDraftError] = useState('')
  const dirty = useRef(false),
    inFlight = useRef<Promise<unknown>>(Promise.resolve())
  function patch(next: Partial<ApplicationInput>) {
    dirty.current = true
    setInput((value) => ({ ...value, ...next }))
  }
  const store = useCallback(() => {
    const payload = input
    inFlight.current = inFlight.current
      .catch(() => {})
      .then(async () => {
        const response = await api.put(path + '/application/draft', payload)
        setSaved(response.data.data.updatedAt)
        setDraftError('')
      })
    return inFlight.current
  }, [input, path])
  useEffect(() => {
    if (!dirty.current || busy || result) return
    const timer = setTimeout(
      () => void store().catch((error) => setDraftError(message(error))),
      650,
    )
    return () => clearTimeout(timer)
  }, [store, busy, result])
  if (result) return <Success {...result} />
  async function submit() {
    setBusy(true)
    try {
      await inFlight.current.catch(() => {})
      await change(async () => {
        const response = await api.post(path + '/apply', { ...input, answers: [] })
        dirty.current = false
        setResult(response.data.data)
      })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="stack">
      <Link to={'/app/find-jobs/' + job._id}>← Back to job</Link>
      <Heading
        title={'Apply for ' + job.title}
        description={job.company + ' · ' + job.city}
      />
      <div className="onboard">
        <aside className="panel steps">
          {steps.map((title, i) => (
            <Button
              key={title}
              className={'step ' + (step === i ? 'active' : '')}
              onClick={() => setStep(i)}
            >
              <span>{i + 1}</span>
              {title}
            </Button>
          ))}
        </aside>
        <section className="panel stack step-content">
          <h2>{steps[step]}</h2>
          {data.changed && (
            <p className="alert">
              The job requirements changed after your draft was saved. Review
              your application before submitting.
            </p>
          )}
          {step === 0 && (
            <div className="form-grid">
              {(
                [
                  ['name', 'Full name'],
                  ['phone', 'Phone'],
                  ['headline', 'Professional headline'],
                ] as const
              ).map(([key, label]) => (
                <label className="field" key={key}>
                  {label}
                  <input
                    value={input[key] ?? ''}
                    onChange={(event) =>
                      patch({ [key]: event.target.value || undefined })
                    }
                  />
                </label>
              ))}
              <ChoiceInput
                label="Location"
                options={locations}
                value={input.location}
                onChange={(value) => patch({ location: value || undefined })}
              />
              <label className="field">
                Email
                <input value={person.email ?? ''} readOnly />
              </label>
            </div>
          )}
          {step === 1 && <PersonSummary person={person} />}
          {step === 2 && (
            <>
              <p>
                Use your profile resume or upload a PDF for this
                application.
              </p>
              {resume && (
                <div className="file-row">
                  <FileText size={18} />
                  <span>{resume.name}</span>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void privateFile(
                        '/application-resumes/' + resume.id,
                        resume,
                        resume.mime === 'application/pdf',
                      )
                    }
                  >
                    View resume
                  </Button>
                </div>
              )}
              {data.profileResume && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setResume(data.profileResume)
                    patch({ resume: undefined })
                  }}
                >
                  Use profile resume
                </Button>
              )}
              <label className="field">
                Upload a resume
                <input
                  type="file"
                  accept=".pdf"
                  disabled={busy}
                  onChange={async (event) => {
                    const file = event.target.files?.[0]
                    if (!file) return
                    if (file.size > 5 * 1024 * 1024) {
                      toast.error('Maximum resume size is 5 MB.')
                      return
                    }
                    setBusy(true)
                    try {
                      const body = new FormData()
                      body.set('file', file)
                      const result = (
                        await api.post(path + '/application/resume', body)
                      ).data.data as Asset
                      setResume(result)
                      patch({ resume: result.id })
                      toast.success('Resume uploaded.')
                    } catch (error) {
                      toast.error(message(error))
                    } finally {
                      setBusy(false)
                    }
                  }}
                />
              </label>
            </>
          )}
          {step === 3 && (
            <label className="field">
              Cover letter {job.coverRequired ? '(required)' : '(optional)'}
              <textarea
                rows={8}
                maxLength={6000}
                value={input.cover}
                onChange={(event) => patch({ cover: event.target.value })}
              />
              <small>{input.cover.length} / 6000 characters</small>
            </label>
          )}
          {step === steps.length - 1 && (
            <>
              <PersonSummary
                person={{
                  ...person,
                  name: input.name,
                  phone: input.phone,
                  location: input.location,
                  headline: input.headline,
                }}
              />
              <p>
                Resume &middot;{' '}
                {resume?.name ?? 'Choose a resume before submitting'}
              </p>
              {input.cover && <p className="preserve-lines">{input.cover}</p>}
              <label className="check">
                <input
                  type="checkbox"
                  checked={input.consent}
                  onChange={(event) => patch({ consent: event.target.checked })}
                />{' '}
                I confirm this information is accurate and consent to sharing it
                with this employer for this application.
              </label>
            </>
          )}
          {draftError && (
            <p className="error" role="alert">
              Draft could not be saved. {draftError}
            </p>
          )}
          {saved && <small>Draft saved {datetime(saved)}</small>}
          <div className="form-actions">
            <Button
              variant="ghost"
              disabled={!step || busy}
              onClick={() => setStep(step - 1)}
            >
              Back
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await store()
                  navigate('/app/find-jobs/applications?status=DRAFT')
                } catch (error) {
                  toast.error(message(error))
                } finally {
                  setBusy(false)
                }
              }}
            >
              Save and exit
            </Button>
            {step === steps.length - 1 ? (
              <Button
                disabled={busy || !input.consent}
                onClick={() => void submit()}
              >
                {busy ? 'Submitting…' : 'Submit application'}
              </Button>
            ) : (
              <Button disabled={busy} onClick={() => setStep(step + 1)}>
                Continue
              </Button>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
function renderAnswer(value: unknown) {
  return Array.isArray(value)
    ? value.join(', ')
    : typeof value === 'boolean'
      ? value
        ? 'Yes'
        : 'No'
      : String(value ?? '—')
}
function PersonSummary({ person }: { person?: Person }) {
  if (!person) return null
  const fields = [
    ['Name', person.name],
    ['Email', person.email],
    ['Phone', person.phone],
    ['Location', person.location],
    ['Headline', person.headline],
    ['Designation', person.designation],
    [
      'Experience',
      person.experience === undefined
        ? undefined
        : person.experience + ' years',
    ],
    ['Career status', person.careerStatus],
    ['Skills', person.skills],
    ['Education', person.qualification],
    [
      'Expected salary',
      person.expectedSalary?.minimum === undefined
        ? undefined
        : [
            person.expectedSalary.minimum,
            person.expectedSalary.currency,
            person.expectedSalary.period,
          ].join(' '),
    ],
    ['Notice period', person.notice],
    ['Availability', person.availability],
  ]
  return (
    <dl className="summary-grid">
      {fields
        .filter(([, value]) => value !== undefined && value !== '')
        .map(([key, value]) => (
          <div key={String(key)}>
            <dt>{key}</dt>
            <dd>{renderAnswer(value)}</dd>
          </div>
        ))}
    </dl>
  )
}
const tabs: [string, string][] = [
  ['', 'All applications'],
  ['DRAFT', 'In progress'],
  ['SUBMITTED', 'Submitted'],
  ['UNDER_REVIEW', 'Under review'],
  ['SHORTLISTED', 'Shortlisted'],
  ['INTERVIEW_SCHEDULED', 'Interviews'],
  ['OFFER_RECEIVED', 'Open offers'],
  ['OFFER_ACCEPTED', 'Accepted offers'],
  ['OFFER_DECLINED', 'Declined offers'],
  ['SELECTED', 'Selected'],
  ['REJECTED', 'Rejected'],
  ['WITHDRAWN', 'Withdrawn'],
  ['archived', 'Archived'],
]
export function Stats({
  stats,
  items,
}: {
  stats?: Record<string, number>
  items: [string, string][]
}) {
  return (
    <div className="stats">
      {items.map(([key, title]) => (
        <article className="panel" key={key}>
          <p>{title}</p>
          <strong>{stats?.[key] ?? '—'}</strong>
        </article>
      ))}
    </div>
  )
}
export const candidateStats: [string, string][] = [
  ['submitted', 'Applications'],
  ['active', 'Active'],
  ['underReview', 'Under review'],
  ['shortlisted', 'Shortlisted'],
  ['interviews', 'Interviews'],
  ['offers', 'Offers'],
  ['unsuccessful', 'Unsuccessful'],
]
const recruiterFilters = [
  { status: '', title: 'All applicants' },
  {
    title: 'Shortlisted',
    status: 'SHORTLISTED',
    empty: 'No shortlisted candidates yet',
    description: 'Candidates you shortlist will appear here.',
  },
  {
    title: 'Upcoming interviews',
    status: 'INTERVIEW_SCHEDULED',
    sort: 'interview',
    empty: 'No upcoming interviews',
    description: 'Interviews you schedule will appear here.',
  },
  {
    title: 'Interviewed',
    status: 'INTERVIEW_COMPLETED',
    empty: 'No interviewed candidates yet',
    description: 'Candidates marked as interview completed will appear here.',
  },
]

export function Tracker({
  role,
  id,
  job,
}: {
  role: 'candidate' | 'recruiter' | 'admin'
  id?: string
  job?: string
}) {
  return id ? (
    <ApplicationDetails id={id} role={role} />
  ) : (
    <ApplicationList role={role} job={job} />
  )
}
function ApplicationList({
  role,
  job,
}: {
  role: 'candidate' | 'recruiter' | 'admin'
  job?: string
}) {
  const { params, set, apply } = useFilters()
  const { pathname, search } = useLocation()
  const queue = role === 'recruiter'
    ? recruiterFilters.find((filter) =>
        filter.status === (params.get('status') ?? '') &&
        (!filter.sort || filter.sort === params.get('sort')),
      )
    : undefined
  const linkState = role === 'recruiter' ? { returnTo: pathname + search } : undefined
  const prefix =
    role === 'admin'
      ? '/admin/applications'
      : role === 'recruiter'
        ? job
          ? '/recruiter/jobs/' + job + '/applications'
          : '/recruiter/applications'
        : '/applications'
  const query = useMarket<Page<Application>>(prefix + '?' + params, true, true),
    stats = useMarket<Record<string, number>>(
      '/applications/stats',
      role === 'candidate',
      true,
    )
  const href =
    role === 'recruiter'
      ? '/app/applicants/'
      : role === 'admin'
        ? '/app/market-applications/'
        : '/app/find-jobs/applications/'
  const change = useChange()
  return (
    <div className="stack">
      <Heading
        title={
          role === 'candidate'
            ? 'Application tracker'
            : role === 'recruiter'
              ? 'Applicants'
              : 'Application oversight'
        }
        description={
          role === 'candidate'
            ? 'Track submissions, interviews, and outcomes in one place.'
            : undefined
        }
      />
      {role === 'recruiter' && (
        <div className="inline market-tabs" role="group" aria-label="Applicant filters">
          {recruiterFilters.map((filter) => (
            <Button
              key={filter.status}
              aria-pressed={queue === filter}
              variant={queue === filter ? 'primary' : 'secondary'}
              onClick={() => {
                const next = new URLSearchParams(params)
                next.delete('page')
                if (filter.status) next.set('status', filter.status)
                else next.delete('status')
                if (filter.sort) next.set('sort', filter.sort)
                else if (next.get('sort') === 'interview') next.delete('sort')
                set(next)
              }}
            >
              {filter.title}
            </Button>
          ))}
        </div>
      )}
      {role === 'candidate' && (
        <>
          <Stats stats={stats.data} items={candidateStats} />
          <div className="inline market-tabs">
            {tabs.map(([id, title]) => (
              <Button
                key={id}
                variant={
                  (
                    id === 'archived'
                      ? params.get('archived') === 'true'
                      : (params.get('status') ?? '') === id &&
                        params.get('archived') !== 'true'
                  )
                    ? 'primary'
                    : 'secondary'
                }
                onClick={() => {
                  const next = new URLSearchParams(params)
                  next.delete('page')
                  next.delete('status')
                  next.delete('archived')
                  if (id === 'archived') next.set('archived', 'true')
                  else if (id) next.set('status', id)
                  set(next)
                }}
              >
                {title}
              </Button>
            ))}
          </div>
        </>
      )}
      <form
        key={params.toString()}
        className="panel filters"
        onSubmit={(event) => {
          const active = params.get('archived')
          if (active) {
            const hidden = document.createElement('input')
            hidden.type = 'hidden'
            hidden.name = 'archived'
            hidden.value = active
            event.currentTarget.append(hidden)
          }
          apply(event)
        }}
      >
        <Input label="Search" name="q" value={params.get('q') ?? undefined} />
        <Input
          label="Company"
          name="company"
          value={params.get('company') ?? undefined}
        />
        <Select
          label="Status"
          name="status"
          options={stages
            .filter((status) => role === 'candidate' || status !== 'DRAFT')
            .map((status) => [status, label(status)])}
          empty="Any status"
          value={params.get('status') ?? undefined}
        />
        <Select
          label="Employment"
          name="employment"
          options={employment}
          empty="Any"
          value={params.get('employment') ?? undefined}
        />
        <Select
          label="Work mode"
          name="mode"
          options={modes}
          empty="Any"
          value={params.get('mode') ?? undefined}
        />
        {role === 'recruiter' && (
          <>
            <Input
              label="Applicant skill"
              name="skills"
              value={params.get('skills') ?? undefined}
            />
            <Input
              label="Minimum experience"
              name="minExperience"
              type="number"
              value={params.get('minExperience') ?? undefined}
            />
          </>
        )}
        <Input
          label="Submitted from"
          name="from"
          type="date"
          value={params.get('from') ?? undefined}
        />
        <Input
          label="Submitted to"
          name="to"
          type="date"
          value={params.get('to') ?? undefined}
        />
        <Select
          name="sort"
          label="Sort"
          options={[
            ['recent', 'Most recently applied'],
            ['updated', 'Most recently updated'],
            ['oldest', 'Oldest'],
            ['interview', 'Upcoming interview'],
          ]}
          value={params.get('sort') ?? 'recent'}
        />
        <Button>Apply filters</Button>
      </form>
      <Async pending={query.isPending} error={query.error}>
        {query.data?.items.length ? (
          query.data.items.map((row) => {
            const staffView = role !== 'candidate'
            const draft = !staffView && row.status === 'DRAFT'
            const destination = draft
              ? '/app/find-jobs/' + row.job + '/apply'
              : href + row._id
            return (
              <article className={staffView ? 'panel hiring-card' : 'panel market-card'} key={row._id}>
                {staffView ? (
                  <div className="hiring-head">
                    <span className="hiring-avatar" aria-hidden>
                      {role === 'admin' ? <FileText size={22} /> : (
                        (row.candidateSnapshot?.name?.trim() || 'Applicant').split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()
                      )}
                    </span>
                    <div>
                      <h3><Link to={destination} state={linkState}>{role === 'admin' ? row.jobSnapshot?.title || 'Job application' : row.candidateSnapshot?.name || 'Applicant'}</Link></h3>
                      <div className="hiring-meta">
                        <span><BriefcaseBusiness />{role === 'admin' ? row.jobSnapshot?.company || 'Company unavailable' : row.jobSnapshot?.title || 'Job application'}</span>
                        {row.jobSnapshot?.city && <span><MapPin />{row.jobSnapshot.city}</span>}
                        {row.jobSnapshot?.employment && <span><Clock />{row.jobSnapshot.employment}</span>}
                        {row.candidateSnapshot?.experience != null && (
                          <span>{row.candidateSnapshot.experience} {row.candidateSnapshot.experience === 1 ? 'year' : 'years'} of experience</span>
                        )}
                      </div>
                      {role === 'recruiter' && row.jobSnapshot?.company && <small>{row.jobSnapshot.company}</small>}
                    </div>
                    <Badge status={row.status} />
                  </div>
                ) : (
                <div className="row">
                  <div>
                    <h3>
                      <Link to={destination} state={linkState}>{row.jobSnapshot?.title ?? 'Job application'}</Link>
                    </h3>
                    <p>
                      {row.jobSnapshot?.company} · {row.jobSnapshot?.city} ·{' '}
                      {row.jobSnapshot?.employment}
                    </p>
                    {row.candidateSnapshot?.name && (
                      <p>
                        {row.candidateSnapshot.name} ·{' '}
                        {row.candidateSnapshot.experience} years
                      </p>
                    )}
                  </div>
                  <Badge status={row.status} />
                </div>
                )}
                <div className="row">
                  <small>
                    {staffView && <CalendarDays size={15} aria-hidden />}
                    {row.reference} ·{' '}
                    {row.submittedAt
                      ? 'Submitted ' + date(row.submittedAt)
                      : 'Draft'}{' '}
                    · Updated {date(row.updatedAt)}
                    {row.interview
                      ? ' · Interview ' + datetime(row.interview.at, row.interview.timezone)
                      : ''}
                  </small>
                  {draft ? (
                    <div className="inline">
                      <Link
                        className="button small"
                        to={destination}
                      >
                        Resume draft
                      </Link>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          if (confirm('Delete this draft?'))
                            void change(
                              () =>
                                api.delete(
                                  '/jobs/' + row.job + '/application/draft',
                                ),
                              'Draft deleted.',
                            )
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  ) : (
                    <Link className={staffView ? 'button small' : 'button secondary small'} to={destination} state={linkState}>
                      View application {staffView && <ArrowRight size={16} aria-hidden />}
                    </Link>
                  )}
                </div>
              </article>
            )
          })
        ) : (
          <div className="panel status-page">
            <h2>{queue?.empty ?? 'No applications here'}</h2>
            <p>{queue?.description ?? 'Applications that match these filters will appear here.'}</p>
          </div>
        )}
        <Pager data={query.data} params={params} set={set} />
      </Async>
    </div>
  )
}
function ApplicationDetails({
  id,
  role,
}: {
  id: string
  role: 'candidate' | 'recruiter' | 'admin'
}) {
  const { state } = useLocation()
  const prefix =
    role === 'candidate'
      ? '/applications'
      : role === 'recruiter'
        ? '/recruiter/applications'
        : '/admin/applications'
  const path = prefix + '/' + id,
    query = useMarket<Application>(path, true, true),
    change = useChange()
  const [withdraw, setWithdraw] = useState(false)
  const [interviewTimeZone, setInterviewTimeZone] = useState<string>()
  const row = query.data
  if (!row)
    return (
      <Async pending={query.isPending} error={query.error}>
        {null}
      </Async>
    )
  const { jobSnapshot: job, resume } = row
  const timeZone = interviewTimeZone ?? row.interview?.timezone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <div className="stack">
      <Link
        to={
          role === 'candidate'
            ? '/app/find-jobs/applications'
            : role === 'recruiter'
              ? state?.returnTo ?? '/app/applicants'
              : '/app/market-applications'
        }
      >
        ← Back to applications
      </Link>
      <Heading
        title={job?.title ?? 'Application details'}
        description={job?.company + ' · ' + row.reference}
        action={<Badge status={row.status} />}
      />
      <div className="two-col">
        <section className="panel stack">
          <h2>Application timeline</h2>
          {row.timeline?.length ? (
            <ol className="timeline">
              {row.timeline.map((event) => (
                <li key={event._id}>
                  <strong>{event.message}</strong>
                  <small>{datetime(event.createdAt)}</small>
                </li>
              ))}
            </ol>
          ) : (
            <p>No events yet.</p>
          )}
          {row.offer && (
            <div className="alert stack">
              <strong>Offer for {row.offer.title}</strong>
              <p>{row.offer.currency} {row.offer.salary.toLocaleString()} ? {row.offer.period} ? {row.offer.employment}</p>
              <p>Proposed start {row.offer.joiningDate} ? Expires {datetime(row.offer.expiresAt)}</p>
              <p className="preserve-lines">{row.offer.message}</p>
              {row.offer.document && (
                <Button variant="secondary" onClick={() => void privateFile(path + '/offer-document', { id: row.offer!.document!, name: 'offer.pdf', kind: 'offer-document', size: 0, mime: 'application/pdf' })}>
                  Download offer PDF
                </Button>
              )}
              <Badge status={row.offer.state === 'PENDING' && Date.parse(row.offer.expiresAt) <= Date.now() ? 'EXPIRED' : row.offer.state} />
              {role === 'candidate' && row.status === 'OFFER_RECEIVED' && row.offer.state === 'PENDING' && Date.parse(row.offer.expiresAt) > Date.now() && (
                <div className="form-actions">
                  {(['ACCEPTED', 'DECLINED'] as const).map((decision) => (
                    <Button key={decision} variant={decision === 'DECLINED' ? 'secondary' : 'primary'} onClick={() => {
                      if (confirm(decision === 'ACCEPTED' ? 'Accept this offer?' : 'Decline this offer?'))
                        void change(() => api.post(path + '/offer-response', { decision }), 'Response recorded.')
                    }}>{decision === 'ACCEPTED' ? 'Accept offer' : 'Decline offer'}</Button>
                  ))}
                </div>
              )}
            </div>
          )}
          {row.interview && (
            <div className="alert">
              <strong>Interview</strong>
              <p>
                {datetime(row.interview.at, row.interview.timezone)} · {row.interview.timezone} ·{' '}
                {row.interview.mode}
              </p>
              {row.interview.url && /^https:\/\//.test(row.interview.url) && (
                <a href={row.interview.url} target="_blank" rel="noreferrer">
                  Join meeting
                </a>
              )}
              <p>{row.interview.location}</p>
              <p className="preserve-lines">{row.interview.instructions}</p>
            </div>
          )}
          <p>
            Submitted {datetime(row.submittedAt)} · Updated{' '}
            {datetime(row.updatedAt)}
          </p>
        </section>
        <section className="panel stack">
          <h2>Submitted information</h2>
          <PersonSummary person={row.candidateSnapshot} />
          {resume && (
            <section className="stack application-resume">
              <h3>Resume</h3>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void privateFile(path + '/resume', resume, resume.mime === 'application/pdf')
                }
              >
                {resume.name}
              </Button>
              <Button
                type="button"
                onClick={() => void privateFile(path + '/resume', resume)}
              >
                <Download size={16} aria-hidden="true" />
                Download resume
              </Button>
            </section>
          )}
          {!!row.input?.answers.length &&
            job?.questions.map((question, i) => (
              <p key={i}>
                <strong>{question.prompt}</strong> ·{' '}
                {renderAnswer(row.input?.answers[i])}
              </p>
            ))}
          {row.input?.cover && (
            <>
              <h3>Cover letter</h3>
              <p className="preserve-lines">{row.input.cover}</p>
            </>
          )}
          {job && (
            <details>
              <summary>Original job description</summary>
              <p className="preserve-lines">{job.description}</p>
            </details>
          )}
        </section>
      </div>
      {role === 'candidate' && (
        <section className="panel stack">
          <h2>Manage application</h2>
          <div className="inline">
            <Button
              variant="secondary"
              onClick={() =>
                void change(
                  () =>
                    api.patch(
                      path + (row.archivedAt ? '/unarchive' : '/archive'),
                    ),
                  row.archivedAt
                    ? 'Application unarchived.'
                    : 'Application archived.',
                )
              }
            >
              {row.archivedAt ? 'Unarchive' : 'Archive'}
            </Button>
            {activeStages.includes(
              row.status as (typeof activeStages)[number],
            ) &&
              row.status !== 'OFFER_RECEIVED' && (
                <Button variant="danger" onClick={() => setWithdraw(!withdraw)}>
                  Withdraw application
                </Button>
              )}
          </div>
          {withdraw && (
            <form
              onSubmit={async (event) => {
                event.preventDefault()
                const reason = new FormData(event.currentTarget).get('reason')
                if (
                  confirm(
                    'Withdraw this application? The recruiter will be notified.',
                  )
                )
                  if (
                    await change(
                      () => api.post(path + '/withdraw', { reason }),
                      'Application withdrawn.',
                    )
                  )
                    setWithdraw(false)
              }}
            >
              <Text name="reason" label="Reason (optional)" />
              <Button variant="danger">Confirm withdrawal</Button>
            </form>
          )}
        </section>
      )}
      {role === 'recruiter' && (
        <section className="panel stack">
          <h2>Recruitment actions</h2>
          <form
            className="inline"
            onSubmit={(event) => {
              event.preventDefault()
              const status = new FormData(event.currentTarget).get('status')
              void change(
                () => api.patch(path + '/status', { status }),
                'Status updated.',
              )
            }}
          >
            <Select
              name="status"
              label="Update status"
              options={[
                'UNDER_REVIEW',
                'SHORTLISTED',
                'INTERVIEW_COMPLETED',
                'SELECTED',
                'REJECTED',
                'CLOSED',
              ].map((status) => [status, label(status)])}
              value="UNDER_REVIEW"
            />
            <Button>Update status</Button>
          </form>
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault()
              const f = new FormData(event.currentTarget),
                values = Object.fromEntries([...f].filter(([, value]) => value))
              void change(
                () =>
                  api.post(path + '/interviews', {
                    ...values,
                    at: interviewInstant(String(values.at), String(values.timezone)),
                  }),
                'Interview saved.',
              )
            }}
          >
            <Input
              name="at"
              label="Interview date and time"
              type="datetime-local"
              min={todayAtMidnight(timeZone)}
              required
              value={localDateTime(row.interview?.at, row.interview?.timezone)}
            />
            <ChoiceInput
              name="timezone"
              label="Time zone"
              options={timeZones}
              required
              value={timeZone}
              onChange={setInterviewTimeZone}
            />
            <Select
              name="mode"
              label="Interview mode"
              options={['Online', 'In person', 'Phone']}
              value={row.interview?.mode ?? 'Online'}
            />
            <Input
              name="url"
              label="Meeting URL"
              type="url"
              value={row.interview?.url}
            />
            <Input
              name="location"
              label="Interview location"
              value={row.interview?.location}
            />
            <Text
              name="instructions"
              label="Instructions"
              value={row.interview?.instructions}
            />
            <div>
              <Button>Save interview</Button>
              {row.status === 'INTERVIEW_SCHEDULED' && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    if (
                      confirm(
                        'Cancel this interview? The candidate will be notified.',
                      )
                    )
                      void change(
                        () => api.delete(path + '/interviews'),
                        'Interview cancelled.',
                      )
                  }}
                >
                  Cancel interview
                </Button>
              )}
            </div>
          </form>
        </section>
      )}
    </div>
  )
}
