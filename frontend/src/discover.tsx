import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Flag,
  Search,
  Share2,
  SlidersHorizontal,
  ShieldCheck,
} from 'lucide-react'
import { api } from './lib.js'
import { Button, Badge } from './components/ui/button.js'
import { employment, modes, reportReasons } from '../../shared/marketplace.js'
import { categories, industries } from '../../shared/fields.js'
import { ChoiceInput } from './choice-input.js'
import { currencies, locations } from './form-options.js'
import {
  Async,
  CompanyMark,
  Heading,
  Input,
  JobCard,
  Pager,
  Pay,
  Save,
  Select,
  Text,
  date,
  shareJob,
  useChange,
  useFilters,
  useMarket,
  type Job,
  type Page,
} from './market-ui.js'
const historyKey = 'jfw-market-searches'
function recentSearches(): string[] {
  try {
    return JSON.parse(localStorage.getItem(historyKey) ?? '[]')
  } catch {
    return []
  }
}
export function Discovery({ page, id, canApply }: { page: string; id?: string; canApply: boolean }) {
  const { params, set, apply } = useFilters()
  const change = useChange()
  const discovery = page === 'find-jobs' || page === 'recommended'
  const [term, setTerm] = useState(params.get('q') ?? ''),
    [suggest, setSuggest] = useState('')
  const [recent, setRecent] = useState(recentSearches)
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState<string>()
  const preview = useRef<HTMLElement>(null)
  const qs = params.toString()
  const [resetKey, setResetKey] = useState(0)
  const filterKey = new URLSearchParams(params)
  filterKey.delete('q')
  filterKey.delete('page')
  const path =
    page === 'recommended'
      ? '/jobs/recommended'
      : page === 'saved'
        ? '/saved-jobs'
        : page === 'recently-viewed'
          ? '/recently-viewed-jobs'
          : '/jobs'
  useEffect(() => setTerm(params.get('q') ?? ''), [params])
  useEffect(() => {
    const timer = setTimeout(() => setSuggest(term.trim()), 300)
    return () => clearTimeout(timer)
  }, [term])
  useEffect(() => {
    if (
      !discovery ||
      (suggest.length < 2 && suggest.length !== 0) ||
      suggest === (params.get('q') ?? '') ||
      suggest !== term.trim()
    )
      return
    const next = new URLSearchParams(params)
    if (suggest) next.set('q', suggest)
    else next.delete('q')
    next.delete('page')
    set(next)
  }, [discovery, suggest, term, params, set])
  const query = useMarket<Page<Job>>(path + '?' + qs, !id)
  const ideas = useMarket<string[]>(
    '/jobs/search/suggestions?q=' + encodeURIComponent(suggest),
    !id && discovery && suggest.length >= 2,
  )
  const title =
    page === 'recommended'
      ? 'Recommended jobs'
      : page === 'saved'
        ? 'Saved jobs'
        : page === 'recently-viewed'
          ? 'Recently viewed'
          : 'Find jobs'
  if (id)
    return <JobDetail id={id} canApply={canApply} back={'/app/find-jobs' + (qs ? '?' + qs : '')} />
  const v = (name: string) => params.get(name) ?? undefined
  function remember(event: FormEvent<HTMLFormElement>) {
    apply(event)
    setExpanded(false)
    if (term.trim()) {
      const next = [
        term.trim(),
        ...recent.filter((item) => item !== term.trim()),
      ].slice(0, 6)
      setRecent(next)
      localStorage.setItem(historyKey, JSON.stringify(next))
    }
  }
  return (
    <div className="stack">
      <Heading
        title={title}
        description={
          discovery
            ? 'Explore open roles and apply with your verified profile.'
            : undefined
        }
        action={
          <div className="inline">
            {page === 'recently-viewed' && (
              <Button
                variant="secondary"
                onClick={() => {
                  if (confirm('Clear your recently viewed jobs?'))
                    void change(
                      () => api.delete('/recently-viewed-jobs'),
                      'History cleared.',
                    )
                }}
              >
                Clear history
              </Button>
            )}
          </div>
        }
      />
      <div className={'market-discovery ' + (discovery ? 'three-part' : '')}>
        <form
          id="job-filters"
          key={page + ':' + resetKey + ':' + filterKey.toString()}
          onSubmit={remember}
          className="panel filters market-filters"
        >
          <label className="field">
            Search jobs
            <div className="job-query">
              <Search size={17} />
              <input
                name="q"
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                list="job-suggestions"
                placeholder="Title, company, skills"
              />
            </div>
          </label>
          <datalist id="job-suggestions">
            {[...new Set([...(ideas.data ?? []), ...recent])].map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          {discovery && (
            <>
              <ChoiceInput name="location" label="Location" options={locations} empty="Any location" value={v('location')} />
            </>
          )}
          <Select
            name="category"
            label="Category"
            options={categories}
            empty="Any category"
            value={v('category')}
          />
          <Select
            name="sort"
            label="Sort"
            value={v('sort')}
            empty={discovery ? 'Recommended order' : 'Most recent'}
            options={
              discovery
                ? [
                    ['recent', 'Newest'],
                    ['relevant', 'Relevance'],
                    ['salary-high', 'Highest salary'],
                    ['salary-low', 'Lowest salary'],
                    ['deadline', 'Deadline'],
                    ['match', 'Preference match'],
                  ]
                : [['deadline', 'Deadline']]
            }
          />
          <div id="job-options" hidden={!expanded}>
            <Select
              name="mode"
              label="Work mode"
              options={modes}
              multiple
              value={v('mode')}
            />
            {discovery && (
              <>
                <Input name="company" label="Company" value={v('company')} />
                <ChoiceInput name="industry" label="Industry" options={industries} empty="Any industry" value={v('industry')} />
                <Select
                  name="employment"
                  label="Employment"
                  options={employment}
                  multiple
                  value={v('employment')}
                />
                <Input
                  name="skills"
                  label="Required skills"
                  placeholder="Separate skills with commas"
                  value={v('skills')}
                />
                <Select
                  name="experience"
                  label="Experience"
                  value={v('experience')}
                  empty="Any experience"
                  options={[
                    ['fresher', 'Fresher'],
                    ['0', '0–1 years'],
                    ['1', '1–3 years'],
                    ['3', '3–5 years'],
                    ['5', '5–10 years'],
                    ['10', '10+ years'],
                  ]}
                />
                <div className="two-col compact">
                  <Input
                    name="min"
                    label="Minimum salary"
                    type="number"
                    value={v('min')}
                  />
                  <Input
                    name="max"
                    label="Maximum salary"
                    type="number"
                    value={v('max')}
                  />
                </div>
                <ChoiceInput
                  name="currency"
                  label="Currency"
                  empty="INR when filtering by salary"
                  options={currencies}
                  value={v('currency')}
                />
                <Select
                  name="period"
                  label="Salary period"
                  value={v('period')}
                  empty="Annual by default"
                  options={['Annual', 'Monthly', 'Hourly']}
                />
                <Select
                  name="days"
                  label="Date posted"
                  value={v('days')}
                  empty="Anytime"
                  options={['1', '3', '7', '14', '30'].map((days) => [
                    days,
                    days === '1' ? 'Last 24 hours' : 'Last ' + days + ' days',
                  ])}
                />
                {(
                  [
                    ['disclosed', 'Disclosed salary'],
                    ['flexible', 'Flexible hours'],
                    ['careerBreak', 'Career break friendly'],
                    ['returnToWork', 'Return to work'],
                    ['deadline', 'Deadline within seven days'],
                  ] as const
                ).map(([key, label]) => (
                  <label className="check" key={key}>
                    <input
                      name={key}
                      value="true"
                      type="checkbox"
                      defaultChecked={v(key) === 'true'}
                    />
                    {label}
                  </label>
                ))}
                <p className="market-hint">
                  <ShieldCheck size={15} /> Listings are from approved employers.
                </p>
              </>
            )}
            {!discovery && (
              <Select
                name="available"
                label="Availability"
                options={[
                  ['available', 'Available'],
                  ['unavailable', 'Closed or unavailable'],
                ]}
                empty="Any availability"
                value={v('available')}
              />
            )}
          </div>
          <div className="market-actions">
            <Button type="button" variant="secondary" aria-controls="job-options"
              aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              <SlidersHorizontal size={16} /> {expanded ? 'Fewer filters' : 'More filters'}
            </Button>
            <Button>Apply filters</Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setResetKey(key => key + 1)
                setTerm('')
                setSuggest('')
                set(new URLSearchParams())
                setExpanded(false)
              }}
            >
              Clear all
            </Button>
          </div>
          {recent.length > 0 && discovery && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                localStorage.removeItem(historyKey)
                setRecent([])
              }}
            >
              Clear recent searches
            </Button>
          )}
        </form>
        <section className="stack market-results">
          <Async pending={query.isPending} error={query.error}>
            <div className="row">
              <strong>
                {query.data?.total ?? 0}{' '}
                {(query.data?.total ?? 0) === 1 ? 'job' : 'jobs'}
              </strong>
            </div>
            <div className="inline">
              {[...params]
                .filter(([key]) => !['page', 'sort'].includes(key))
                .map(([key, value]) => (
                  <Button
                    key={key}
                    className="chip"
                    onClick={() => {
                      const next = new URLSearchParams(params)
                      next.delete(key)
                      next.delete('page')
                      if (key === 'q') {
                        setResetKey(key => key + 1)
                setTerm('')
                        setSuggest('')
                      }
                      set(next)
                    }}
                  >
                    {value} ×
                  </Button>
                ))}
            </div>
            {query.data?.items.length ? (
              query.data.items.map((job) => (
                <JobCard
                  canApply={canApply}
                  key={job._id}
                  job={job}
                  query={qs ? '?' + qs : ''}
                  onSelect={
                    discovery
                      ? () => {
                          if (!preview.current?.getClientRects().length)
                            return false
                          setSelected(job._id)
                          return true
                        }
                      : undefined
                  }
                  extra={
                    page === 'recommended' ? (
                      <Button
                        variant="ghost"
                        onClick={() =>
                          void change(
                            () => api.put('/jobs/' + job._id + '/hide'),
                            'Recommendation hidden.',
                          )
                        }
                      >
                        Hide
                      </Button>
                    ) : page === 'saved' ? (
                      <Button
                        variant="ghost"
                        onClick={() => void shareJob(job)}
                      >
                        Share
                      </Button>
                    ) : undefined
                  }
                />
              ))
            ) : (
              <div className="panel status-page">
                <h2>No jobs to show</h2>
                <p>
                  {discovery
                    ? 'Try a wider search or clear a filter.'
                    : 'Jobs you add will appear here.'}
                </p>
              </div>
            )}
            <Pager data={query.data} params={params} set={set} />
          </Async>
        </section>
        {discovery && (
          <aside ref={preview} className="market-preview">
            {selected ? (
              <JobDetail id={selected} canApply={canApply} compact key={selected} />
            ) : (
              <div className="panel">
                <h3>Job details</h3>
                <p>
                  Select a job to see the role, workplace and application
                  requirements.
                </p>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
export function JobDetail({
  id,
  back,
  canApply,
  compact = false,
}: {
  id: string
  back?: string
  canApply: boolean
  compact?: boolean
}) {
  const query = useMarket<Job>('/jobs/' + id),
    change = useChange()
  const [report, setReport] = useState(false)
  useEffect(() => {
    if (query.data?._id)
      void api.put('/recently-viewed-jobs/' + id).catch(() => {})
  }, [id, query.data?._id])
  const job = query.data
  if (!job)
    return (
      <Async pending={query.isPending} error={query.error}>
        {null}
      </Async>
    )
  const href = '/app/find-jobs/' + id
  const lists = [
    ['Key responsibilities', job.responsibilities],
    ['Required qualifications', job.qualifications],
    ['Required skills', job.skills],
    ['Preferred skills', job.preferredSkills],
    ['Benefits and perks', job.benefits],
  ] as const
  return (
    <section className="stack">
      {back && <Link to={back}>← Back to search</Link>}
      <article className="panel job-detail">
        <div className="job-card-head">
          <CompanyMark job={job} />
          <div>
            <h1>{job.title}</h1>
            <p>
              {job.company} · {job.city}, {job.country}
            </p>
            {job.verified && (
              <span className="inline job-company">
                <ShieldCheck size={16} /> Verified employer
              </span>
            )}
          </div>
        </div>
        <div className="job-meta">
          <span>
            {job.mode} · {job.employment}
          </span>
          <span>
            {job.minExperience}–{job.maxExperience} years
          </span>
          <Pay job={job} />
        </div>
        <p>
          Posted {date(job.publishedAt)} · Applications close{' '}
          {date(job.deadline)}
        </p>
        <div className="inline market-apply">
          {job.application ? (
            <Link
              className="button"
              to={'/app/find-jobs/applications/' + job.application._id}
            >
              View application
            </Link>
          ) : job.available ? (
            canApply && (
              <Link className="button" to={href + '/apply'}>
                Apply now
              </Link>
            )
          ) : (
            <Badge status={job.status} />
          )}
          <Save job={job} />
          <Button
            variant="ghost"
            onClick={() => void shareJob(job)}
            aria-label="Share job"
          >
            <Share2 size={17} />
          </Button>
          <Button variant="ghost" onClick={() => setReport(!report)}>
            <Flag size={16} /> Report
          </Button>
        </div>
        {report && (
          <form
            className="review-box"
            onSubmit={async (event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              if (
                await change(
                  () =>
                    api.post(
                      '/jobs/' + id + '/report',
                      Object.fromEntries(form),
                    ),
                  'Report received.',
                )
              )
                setReport(false)
            }}
          >
            <Select
              name="reason"
              label="Report reason"
              value={reportReasons[0]}
              options={reportReasons}
            />
            <Text name="description" label="Description (optional)" />
            <Button>Submit report</Button>
          </form>
        )}
        {job.match?.reasons.length ? (
          <p className="alert">
            {job.match.score}% preference match ·{' '}
            {job.match.reasons.join(' · ')}
          </p>
        ) : null}
        <h2>About the role</h2>
        <p className="preserve-lines">{job.description}</p>
        {lists.map(
          ([title, items]) =>
            items.length > 0 && (
              <section key={title}>
                <h3>{title}</h3>
                <ul className="market-list">
                  {items.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </section>
            ),
        )}
        <h3>Workplace</h3>
        <p>
          {job.department} · {job.vacancies}{' '}
          {job.vacancies === 1 ? 'vacancy' : 'vacancies'}
          {job.flexible ? ' · Flexible hours' : ''}
          {job.returnToWork ? ' · Return-to-work opportunity' : ''}
          {job.careerBreak ? ' · Career-break friendly' : ''}
        </p>
        <h3>About {job.company}</h3>
        <p>{job.companyDetails?.description}</p>
        <p>
          {[
            job.companyDetails?.industry,
            job.companyDetails?.size,
            job.companyDetails?.headquarters,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {job.companyDetails?.website &&
          /^https?:\/\//.test(job.companyDetails.website) && (
            <a
              href={job.companyDetails.website}
              target="_blank"
              rel="noreferrer"
            >
              Company website / LinkedIn profile
            </a>
          )}
        <p className="alert">
          Keep your application on the platform. Report any request for money or
          sensitive financial details.
        </p>
        {compact && <Link to={href}>Open full job details</Link>}
      </article>
      {!compact && !!job.related?.length && (
        <>
          <h2>Similar roles and company openings</h2>
          <div className="two-col">
            {job.related.map((item) => (
              <JobCard key={item._id} job={item} canApply={canApply} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
