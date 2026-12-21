import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, ClipboardCheck, Building2, Plus, BriefcaseBusiness, MapPin, Clock, CalendarDays, Users, Settings2, Pause, Trash2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { api, message } from './lib.js'
import { Button, Badge } from './components/ui/button.js'
import { categories } from '../../shared/fields.js'
import { ChoiceInput } from './choice-input.js'
import { citiesFor, countries, states } from './form-options.js'
import {
  employment,
  postingInput,
  jobStatuses,
  levels,
  modes,
  type PostingInput,
} from '../../shared/marketplace.js'
import { Stats, Tracker } from './applications.js'
import {
  Async,
  Heading,
  Input,
  Pager,
  Pay,
  Select,
  Text,
  date,
  label,
  localDateTime,
  todayAtMidnight,
  useChange,
  useFilters,
  useMarket,
  type Job,
  type Page,
} from './market-ui.js'
export const recruiterStats: [string, string][] = [
  ['jobs', 'Total jobs'],
  ['published', 'Published'],
  ['drafts', 'Drafts'],
  ['closed', 'Closed'],
  ['expired', 'Expired'],
  ['submitted', 'Applications'],
  ['shortlisted', 'Shortlisted'],
  ['interviews', 'Scheduled interviews'],
  ['selected', 'Selected'],
]
export function RecruiterMarket({
  page,
  id,
  subpage,
}: {
  page: string
  id?: string
  subpage?: string
}) {
  if (page === 'applicants') return <Tracker role="recruiter" id={id} />
  if (page === 'post-job') return <JobEditor />
  if (id && subpage === 'applications')
    return <Tracker role="recruiter" job={id} />
  if (id) return <RecruiterEditor id={id} />
  return <Inventory />
}
function RecruiterEditor({ id }: { id: string }) {
  const query = useMarket<Job>('/recruiter/jobs/' + id)
  return (
    <Async pending={query.isPending} error={query.error}>
      {query.data && <JobEditor job={query.data} key={id} />}
    </Async>
  )
}
function JobControls({ job, detail = false }: { job: Job; detail?: boolean }) {
  const [busy, setBusy] = useState(false)
  const change = useChange()
  const navigate = useNavigate()
  const path = '/recruiter/jobs/' + job._id
  const paused = job.status === 'PAUSED'
  async function run(action: 'delete' | 'pause' | 'publish') {
    const question = {
      delete: 'Delete “' + job.title + '”? This cannot be undone. Existing applications will be kept.',
      pause: 'Pause “' + job.title + '”? New applications will stop. Resuming requires approval.',
      publish: 'Submit “' + job.title + '” for approval again?',
    }
    if (!confirm(question[action])) return
    setBusy(true)
    await change(async () => {
      if (action === 'delete') {
        await api.delete(path)
        if (detail) navigate('/app/jobs', { replace: true })
      } else await api.post(path + '/' + action)
    }, { delete: 'Job deleted.', pause: 'Job paused.', publish: 'Submitted for approval.' }[action])
    setBusy(false)
  }
  return (
    <>
      <Button type="button" variant="secondary" size="small"
        disabled={busy || (!paused && job.status !== 'PUBLISHED')}
        title={!paused && job.status !== 'PUBLISHED' ? 'Only active jobs can be paused' : undefined}
        onClick={() => void run(paused ? 'publish' : 'pause')}>
        {paused ? <><Send size={16} /> Resubmit for approval</> : <><Pause size={16} /> Pause job</>}
      </Button>
      <Button type="button" variant="danger" size="small" disabled={busy}
        onClick={() => void run('delete')}>
        <Trash2 size={16} /> Delete job
      </Button>
    </>
  )
}
function Inventory() {
  const { params, set, apply } = useFilters()
  const query = useMarket<Page<Job>>('/recruiter/jobs?' + params)
  const stats = useMarket<Record<string, number>>('/recruiter/jobs/stats')
  return (
    <div className="stack">
      <Heading
        title="Manage jobs"
        description="Publish roles and manage their availability."
        action={
          <Link className="button" to="/app/post-job">
            <Plus size={17} /> Create job
          </Link>
        }
      />
      <Stats stats={stats.data} items={recruiterStats} />
      <form className="panel filters" onSubmit={apply}>
        <Input
          name="q"
          label="Search jobs"
          value={params.get('q') ?? undefined}
        />
        <Select
          name="status"
          label="Status"
          options={jobStatuses.map((value) => [value, label(value)])}
          empty="Any status"
          value={params.get('status') ?? undefined}
        />
        <Button>Apply filters</Button>
      </form>
      <Async pending={query.isPending} error={query.error}>
        {query.data?.items.length ? (
          query.data.items.map((job) => (
            <article className="panel hiring-card" key={job._id}>
              <div className="hiring-head">
                <span className="hiring-avatar"><BriefcaseBusiness size={22} aria-hidden /></span>
                <div>
                  <h3><Link to={'/app/jobs/' + job._id}>{job.title}</Link></h3>
                  <div className="hiring-meta">
                    {job.city && <span><MapPin />{job.city}</span>}
                    {job.mode && <span>{job.mode}</span>}
                    {job.employment && <span><Clock />{job.employment}</span>}
                  </div>
                </div>
                <Badge status={job.status} />
              </div>
              <div className="row">
                <small><CalendarDays size={15} aria-hidden />Deadline {date(job.deadline)}</small>
                <div className="inline">
                  <JobControls job={job} />
                  <Link
                    className="button secondary small"
                    to={'/app/jobs/' + job._id + '/applications'}
                  >
                    <Users size={16} aria-hidden /> Applicants
                  </Link>
                  <Link
                    className="button small"
                    to={'/app/jobs/' + job._id}
                  >
                    <Settings2 size={16} aria-hidden /> Manage job
                  </Link>
                </div>
              </div>
            </article>
          ))
        ) : (
          <div className="panel status-page">
            <h2>No jobs here</h2>
            <p>Create a draft to start hiring.</p>
          </div>
        )}
        <Pager data={query.data} params={params} set={set} />
      </Async>
    </div>
  )
}
function JobEditor({ job }: { job?: Job }) {
  const [preview, setPreview] = useState<PostingInput>()
  const [busy, setBusy] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [dirty, setDirty] = useState(false)
  const resetsApproval = job && ['PUBLISHED', 'PAUSED', 'EXPIRED', 'PENDING_APPROVAL'].includes(job.status)
  const [error, setError] = useState('')
  const [country, setCountry] = useState(job?.country ?? 'India')
  const [state, setState] = useState(job?.state ?? '')
  const [city, setCity] = useState(job?.city ?? '')
  const navigation = useNavigate()
  const change = useChange()
  const path = '/recruiter/jobs' + (job ? '/' + job._id : '')
  const reopening = job?.status === 'CLOSED'
  const changesRequested = job?.status === 'CHANGES_REQUESTED'
  const canEdit = !reopening && job?.status !== 'ARCHIVED'
  const canPublish =
    !!job && ['DRAFT', 'REJECTED', 'CHANGES_REQUESTED', 'CLOSED'].includes(job.status)
  const actionsByStatus: Record<string, string[]> = {
    PUBLISHED: ['close'],
    PAUSED: ['close'],
    PENDING_APPROVAL: ['close'],
    DRAFT: ['archive'],
    REJECTED: ['archive'],
    CHANGES_REQUESTED: ['archive'],
    CLOSED: ['archive'],
    EXPIRED: ['archive'],
    ARCHIVED: ['unarchive'],
  }
  const actions = job ? actionsByStatus[job.status] ?? [] : []

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget))
      const deadline = new Date(String(values.deadline))
      if (deadline.getTime() <= Date.now())
        throw new Error('Choose an application deadline in the future.')
      const body = postingInput.parse({
        ...values,
        deadline: deadline.toISOString(),
        minExperience: Number(values.minExperience),
        maxExperience: Number(values.maxExperience),
        vacancies: Number(values.vacancies),
      })
      if (
        (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ===
        'preview'
      ) {
        setPreview(body)
        return
      }
      setBusy(true)
      const saved = await change(
        async () => {
          const response = await (job
            ? api.patch(path, body)
            : api.post(path, body))
          if (!job)
            navigation('/app/jobs/' + response.data.data._id, { replace: true })
        },
        resetsApproval ? 'Draft saved. Submit it for approval to publish.' : job ? 'Job updated.' : 'Draft created.',
      )
      if (saved) setDirty(false)
    } catch (error) {
      const issue =
        error instanceof Error && 'issues' in error
          ? (error.issues as { message: string }[])[0]?.message
          : undefined
      setError(issue ?? message(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <Link to="/app/jobs">Back to Manage jobs</Link>
      <Heading
        title={job ? 'Manage ' + job.title : 'Post a job'}
        action={job && <Badge status={job.status} />}
      />
      {job && (
        <div className="panel inline">
          <JobControls job={job} detail />
          {actions.map((action) => (
            <Button
              key={action}
              variant="secondary"
              onClick={() => {
                if (confirm(label(action) + ' this job?'))
                  void change(
                    () => api.post(path + '/' + action),
                    label(action) + ' request completed.',
                  )
              }}
            >
              {label(action)}
            </Button>
          ))}
          <Link
            className="button secondary"
            to={'/app/jobs/' + job._id + '/applications'}
          >
            View applicants
          </Link>
          {job.reason && !changesRequested && <p>{job.reason}</p>}
        </div>
      )}
      {changesRequested && job.reason && (
        <section className="panel stack">
          <h2>More information requested</h2>
          <p className="preserve-lines">{job.reason}</p>
        </section>
      )}
      {preview && (
        <article className="panel stack">
          <div className="row">
            <h2>{preview.title}</h2>
            <Button variant="ghost" onClick={() => setPreview(undefined)}>
              Close preview
            </Button>
          </div>
          <p>
            {preview.city} ? {preview.employment} ? {preview.mode}
          </p>
          <p className="preserve-lines">{preview.description}</p>
        </article>
      )}
      {(canEdit || canPublish) && (
        <section className="panel stack">
          {canEdit && (
            <form id="job-edit" className="stack" onSubmit={save} onChange={() => setDirty(true)}>
              <h2>Role details</h2>
              <div className="form-grid">
                <Input name="title" label="Job title" value={job?.title} required />
                <ChoiceInput
                  name="country"
                  label="Country"
                  options={countries}
                  value={country}
                  required
                  onChange={(next) => {
                    setCountry(next)
                    setState('')
                    setCity('')
                  }}
                />
                <ChoiceInput
                  key={country}
                  name="state"
                  label="State"
                  options={country === 'India' ? states : []}
                  value={state}
                  required
                  onChange={(next) => {
                    setState(next)
                    setCity('')
                  }}
                />
                <ChoiceInput
                  key={country + ':' + state}
                  name="city"
                  label="City"
                  options={country === 'India' ? citiesFor(state) : []}
                  value={city}
                  onChange={setCity}
                  required
                />
                <Select
                  name="category"
                  label="Category"
                  options={categories}
                  value={job?.category}
                  empty="Select a category"
                  required
                />
                <Select
                  name="employment"
                  label="Employment type"
                  options={employment}
                  value={job?.employment}
                  empty="Select employment type"
                  required
                />
                <Select
                  name="mode"
                  label="Work mode"
                  options={modes}
                  value={job?.mode}
                  empty="Select work mode"
                  required
                />
                <Select
                  name="level"
                  label="Experience level"
                  options={levels}
                  value={job?.level}
                  empty="Select experience level"
                  required
                />
                <Input
                  name="minExperience"
                  label="Minimum experience (years)"
                  type="number"
                  value={job?.minExperience}
                  required
                />
                <Input
                  name="maxExperience"
                  label="Maximum experience (years)"
                  type="number"
                  value={job?.maxExperience}
                  required
                />
                <Input
                  name="vacancies"
                  label="Vacancies"
                  type="number"
                  value={job?.vacancies}
                  required
                />
                <Input
                  name="deadline"
                  label="Application deadline"
                  type="datetime-local"
                  min={todayAtMidnight()}
                  value={localDateTime(job?.deadline)}
                  required
                />
                <Text
                  name="description"
                  label="Job description"
                  value={job?.description}
                  required
                />
              </div>
              {error && (
                <p className="alert error" role="alert">
                  {error}
                </p>
              )}
              {resetsApproval && (
                <p className="alert">
                  Saving changes returns this job to drafts. It will be hidden from job seekers
                  until you submit it again and an admin approves it.
                </p>
              )}
    
            </form>
          )}
          {canPublish && (
            <form
              id="job-approval" hidden={!reopening && !changesRequested} className={reopening || changesRequested ? "stack" : undefined}
              onSubmit={async (event) => {
                event.preventDefault()
                const values = new FormData(event.currentTarget)
                setPublishing(true)
                try {
                  await change(
                    () => reopening
                      ? api.post(path + '/reopen', {
                          deadline: new Date(String(values.get('deadline'))).toISOString(),
                        })
                      : api.post(path + '/publish', changesRequested
                          ? { response: values.get('response') }
                          : undefined),
                    'Listing submitted for admin review.',
                  )
                } finally {
                  setPublishing(false)
                }
              }}
            >
              {reopening && (
                <>
                  <h2>Reopen this job</h2>
                  <p>The listing will reopen after an administrator approves it.</p>
                  <Input
                    name="deadline"
                    label="Application deadline"
                    type="datetime-local"
                    min={todayAtMidnight()}
                    value={job && new Date(job.deadline) > new Date() ? localDateTime(job.deadline) : undefined}
                    required
                  />
                </>
              )}
              {changesRequested && (
                <Text name="response" label="Response to the admin (optional)" />
              )}
            </form>
          )}
          {canPublish && dirty && <p>Save your changes before submitting for approval.</p>}
          <div className="inline">
            {canEdit && (
              <>
                <Button form="job-edit" value="preview" variant="secondary" disabled={busy || publishing}>
                  Preview
                </Button>
                <Button form="job-edit" disabled={busy || publishing}>
                  {job ? 'Save changes' : 'Save draft'}
                </Button>
              </>
            )}
            {canPublish && (
              <Button form="job-approval" disabled={publishing || busy || dirty}>
                {reopening
                  ? 'Submit reopening for approval'
                  : changesRequested ? 'Resubmit for approval' : 'Submit for approval'}
              </Button>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
export function MarketplaceModeration({
  page,
  id,
}: {
  page: string
  id?: string
}) {
  if (page === 'market-applications') return <Tracker role="admin" id={id} />
  if (id) return <AdminJob id={id} />
  return <AdminJobs pending={false} />
}
export function AdminJobs({ pending }: { pending: boolean }) {
  const { params, set, apply } = useFilters(),
    backend = new URLSearchParams(params)
  backend.delete('view')
  const reviewState = pending ? { approvals: params.toString() } : undefined
  if (pending) backend.set('status', 'PENDING_APPROVAL')
  const query = useMarket<Page<Job>>('/admin/jobs?' + backend)
  return (
    <div className="stack">
      <Heading title={pending ? 'Job approvals' : 'All jobs'} />
      <form className="panel filters" onSubmit={apply}>
        {pending && <input type="hidden" name="view" value="job-approvals" />}
        <Input name="q" label="Search" value={params.get('q') ?? undefined} />
        <Input
          name="company"
          label="Company"
          value={params.get('company') ?? undefined}
        />
        {!pending && (
          <Select
            name="status"
            label="Status"
            options={jobStatuses.map((value) => [value, label(value)])}
            empty="Any status"
            value={params.get('status') ?? undefined}
          />
        )}
        <Input
          name="from"
          label="Created from"
          type="date"
          value={params.get('from') ?? undefined}
        />
        <Input
          name="to"
          label="Created to"
          type="date"
          value={params.get('to') ?? undefined}
        />
        <Button>Apply filters</Button>
      </form>
      <Async pending={query.isPending} error={query.error}>
        {query.data?.items.length ? (
          query.data.items.map((job) => (
            <article className="panel hiring-card" key={job._id}>
              <div className="hiring-head">
                <span className="hiring-avatar" aria-hidden><BriefcaseBusiness size={22} /></span>
                <div>
                  <h3><Link state={reviewState} to={'/app/market-jobs/' + job._id}>{job.title}</Link></h3>
                  <div className="hiring-meta">
                    <span>{job.company}</span>
                    {job.city && <span><MapPin />{job.city}</span>}
                    {job.employment && <span><Clock />{job.employment}</span>}
                  </div>
                </div>
                <Badge status={job.status} />
              </div>
              <div className="row">
                <small><CalendarDays size={15} aria-hidden />Deadline {date(job.deadline)}</small>
                <Link className="button small" state={reviewState} to={'/app/market-jobs/' + job._id}>
                  {job.status === 'PENDING_APPROVAL' ? 'Review job' : 'View job'}
                </Link>
              </div>
            </article>
          ))
        ) : (
          <p className="panel">No matching jobs.</p>
        )}
        <Pager data={query.data} params={params} set={set} />
      </Async>
    </div>
  )
}
function JobReviewDetails({ job }: { job: Job }) {
  const location = [job.city, job.state, job.country].filter(Boolean).join(', ')
  const experience = job.minExperience === job.maxExperience
    ? String(job.minExperience)
    : `${job.minExperience}–${job.maxExperience}`
  const arrangements = [
    job.flexible && 'Flexible hours',
    job.careerBreak && 'Career break friendly',
    job.returnToWork && 'Return to work',
  ].filter(Boolean)
  const lists = [
    ['Responsibilities', job.responsibilities],
    ['Qualifications', job.qualifications],
    ['Required skills', job.skills],
    ['Preferred skills', job.preferredSkills],
    ['Benefits', job.benefits],
  ] as const
  return (
    <article className="panel listing-review">
      <header>
        <span className="listing-symbol"><BriefcaseBusiness size={25} /></span>
        <div>
          <h1>{job.title}</h1>
          <p><Building2 size={15} /> {job.company}</p>
        </div>
        <Badge status={job.status} />
      </header>
      <dl className="listing-highlights">
        <div><dt><MapPin /> Location</dt><dd>{location || 'Not specified'}</dd></div>
        <div><dt><Clock /> Experience</dt><dd>{experience} {experience === '1' ? 'year' : 'years'}</dd></div>
        <div><dt><Users /> Vacancies</dt><dd>{job.vacancies}</dd></div>
        <div><dt><CalendarDays /> Application deadline</dt>
          <dd><time dateTime={job.deadline}>{new Date(job.deadline).toLocaleString('en-IN', {
            day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
          })}</time></dd>
        </div>
      </dl>
      <div className="listing-body">
        <div className="listing-copy">
          <section>
            <h2>Job description</h2>
            <p className="preserve-lines">{job.description}</p>
          </section>
          {lists.map(([title, items]) => items?.length > 0 && (
            <section key={title}>
              <h2>{title}</h2>
              <ul className={title.endsWith('skills') ? 'listing-skills' : undefined}>
                {items.map((item, i) => <li key={i}>{item}</li>)}
              </ul>
            </section>
          ))}
          {job.questions.length > 0 && (
            <section>
              <h2>Screening questions</h2>
              <ol>
                {job.questions.map((question, index) => (
                  <li key={index}>
                    {question.prompt}
                    <small>{label(question.type)} · {question.required ? 'Required' : 'Optional'}</small>
                    {question.options?.length > 0 && <p>{question.options.join(' · ')}</p>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
        <section className="listing-facts">
          <h2>Job details</h2>
          <dl>
            <div><dt>Category</dt><dd>{job.category}</dd></div>
            {job.industry && <div><dt>Industry</dt><dd>{job.industry}</dd></div>}
            {job.department && <div><dt>Department</dt><dd>{job.department}</dd></div>}
            <div><dt>Employment type</dt><dd>{job.employment}</dd></div>
            <div><dt>Work mode</dt><dd>{job.mode}</dd></div>
            <div><dt>Seniority</dt><dd>{job.level}</dd></div>
            <div><dt>Salary</dt><dd>{job.salaryVisible && job.salaryMin != null && job.salaryMax != null
              ? <Pay job={job} /> : 'Not disclosed'}</dd></div>
            {job.joiningDate && <div><dt>Joining date</dt><dd>{date(job.joiningDate + 'T00:00:00')}</dd></div>}
            {job.coverRequired != null && <div><dt>Cover letter</dt><dd>{job.coverRequired ? 'Required' : 'Optional'}</dd></div>}
            {arrangements.length > 0 && <div><dt>Work options</dt><dd>{arrangements.join(', ')}</dd></div>}
            {job.publishedAt && <div><dt>Published</dt><dd>{date(job.publishedAt)}</dd></div>}
            {job.updatedAt && <div><dt>Last updated</dt><dd>{date(job.updatedAt)}</dd></div>}
          </dl>
        </section>
      </div>
      {(job.reason || job.reviewResponse) && (
        <footer>
          {job.reason && <><h3>Moderation note</h3><p className="preserve-lines">{job.reason}</p></>}
          {job.reviewResponse && <><h3>Recruiter response</h3><p className="preserve-lines">{job.reviewResponse}</p></>}
        </footer>
      )}
    </article>
  )
}

function AdminJob({ id }: { id: string }) {
  const { state } = useLocation()
  const path = '/admin/jobs/' + id,
    query = useMarket<Job>(path),
    change = useChange()
  const job = query.data
  return (
    <Async pending={query.isPending} error={query.error}>
      {job && (
        <div className="stack">
          <Link className="listing-back" to={state?.approvals != null ? '/app/job-approvals?' + state.approvals : '/app/market-jobs'}>
            <ArrowLeft size={16} /> {state?.approvals != null ? 'Job approvals' : 'All jobs'}
          </Link>
          <JobReviewDetails job={job} />
          {['PENDING_APPROVAL', 'PUBLISHED'].includes(job.status) && (
            <form
              className="panel listing-decision"
              onSubmit={(event) => {
                event.preventDefault()
                const action = (
                  event.nativeEvent as SubmitEvent
                ).submitter?.getAttribute('value')
                const reason = String(
                  new FormData(event.currentTarget).get('reason') ?? '',
                ).trim()
                if (action !== 'approve' && !reason) {
                  toast.error(action === 'request-info'
                    ? 'Describe the information you need from the recruiter.'
                    : 'Enter a reason for this decision.')
                  return
                }
                if (action && confirm(action === 'request-info'
                  ? 'Send this request to the recruiter?'
                  : label(action) + ' this job?'))
                  void change(
                    () => api.post(path + '/' + action, { reason, reviewedAt: job.updatedAt }),
                    action === 'request-info'
                      ? 'Information request sent.'
                      : 'Moderation decision saved.',
                  )
              }}
            >
              <h2><ClipboardCheck size={20} /> Review decision</h2>
              <p>{job.status === 'PUBLISHED'
                ? 'Explain why this job should be unpublished.'
                : 'Add a reason if you reject this job or request more information.'}</p>
              <Text name="reason" label="Moderation reason or information needed" />
              <div className="inline">
                {job.status === 'PUBLISHED' ? (
                  <Button value="unpublish" variant="danger">
                    Unpublish
                  </Button>
                ) : (
                  <>
                    <Button value="approve">Approve and publish</Button>
                    <Button value="request-info" variant="secondary">
                      Request for more information
                    </Button>
                    <Button value="reject" variant="danger">
                      Reject
                    </Button>
                  </>
                )}
              </div>
            </form>
          )}
        </div>
      )}
    </Async>
  )
}
