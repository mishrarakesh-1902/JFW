import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Bookmark,
  BriefcaseBusiness,
  MapPin,
  ShieldCheck,
  ArrowUpRight,
} from 'lucide-react'
import { toast } from 'sonner'
import type { JobInput } from '../../shared/marketplace.js'
import { api, get, human, message } from './lib.js'
import { Button, Badge } from './components/ui/button.js'
export type Job = JobInput & {
  _id: string
  company: string
  status: string
  publishedAt?: string
  updatedAt?: string
  available?: boolean
  verified?: boolean
  hasLogo?: boolean
  saved?: boolean
  application?: { _id: string; status: string }
  match?: { score: number; reasons: string[] }
  companyDetails?: {
    name?: string
    description?: string
    industry?: string
    size?: string
    headquarters?: string
    website?: string
  }
  related?: Job[]
  viewedAt?: string
  revision: number
  reason?: string
  reviewResponse?: string
}
export type Page<T> = { items: T[]; total: number; page: number }
export function useMarket<T>(path: string, enabled = true, poll = false) {
  return useQuery({
    queryKey: ['market', path],
    queryFn: () => get<T>(path),
    enabled,
    refetchInterval: poll ? 30000 : false,
  })
}
export function useChange() {
  const cache = useQueryClient()
  return async (action: () => Promise<unknown>, success?: string) => {
    try {
      await action()
      await cache.invalidateQueries({ queryKey: ['market'] })
      if (success) toast.success(success)
      return true
    } catch (error) {
      toast.error(message(error))
      return false
    }
  }
}
export function Async({
  pending,
  error,
  children,
}: {
  pending: boolean
  error: unknown
  children: ReactNode
}) {
  return pending ? (
    <div className="skeleton loading" aria-label="Loading" />
  ) : error ? (
    <p className="panel error" role="alert">
      {message(error)}
    </p>
  ) : (
    <>{children}</>
  )
}
export function Heading({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <header className="row market-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </header>
  )
}
export const date = (value?: string) =>
  value
    ? new Date(value).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '—'
export function datetime(value?: string, timeZone?: string) {
  if (!value) return '—'
  const date = new Date(value)
  try {
    return date.toLocaleString(undefined, { timeZone })
  } catch {
    return date.toLocaleString()
  }
}
function zonedLocalDateTime(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const { year, month, day, hour, minute } = Object.fromEntries(
    formatter.formatToParts(date).map(({ type, value }) => [type, value]),
  )
  return `${year}-${month}-${day}T${hour}:${minute}`
}
export function localDateTime(value?: string, timeZone?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (timeZone) {
    try {
      return zonedLocalDateTime(date, timeZone)
    } catch {
      // Older interviews may have a free-text time zone.
    }
  }
  return new Date(+date - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}
export function todayAtMidnight(timeZone?: string) {
  return localDateTime(new Date().toISOString(), timeZone).slice(0, 10) + 'T00:00'
}
export function interviewInstant(local: string, timeZone: string) {
  const requested = Date.parse(local + 'Z')
  const day = 86400000
  let matches: number[]
  try {
    // Check offsets on both sides of a possible daylight saving transition.
    const offsets = new Set([-day, 0, day].map((delta) => {
      const sample = requested + delta
      return Date.parse(zonedLocalDateTime(new Date(sample), timeZone) + 'Z') - sample
    }))
    matches = [...offsets]
      .map((offset) => requested - offset)
      .filter((instant) => zonedLocalDateTime(new Date(instant), timeZone) === local)
  } catch {
    throw new Error('Enter a valid time zone, such as Asia/Kolkata.')
  }
  if (matches.length !== 1)
    throw new Error('Choose a time that occurs once in this time zone.')
  return new Date(matches[0]).toISOString()
}
export const lines = (value: FormDataEntryValue | null) =>
  String(value ?? '')
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
export function Select({
  name,
  label,
  options,
  value,
  empty,
  multiple = false,
  required = false,
}: {
  name: string
  label: string
  options: readonly (string | [string, string])[]
  value?: string
  empty?: string
  multiple?: boolean
  required?: boolean
}) {
  return (
    <label className="field">
      {label}
      {required && (
        <span className="required" aria-hidden="true">
          {' '}
          *
        </span>
      )}
      <select
        name={name}
        multiple={multiple}
        required={required}
        defaultValue={multiple ? (value?.split(',') ?? []) : (value ?? '')}
      >
        {empty && <option value="">{empty}</option>}
        {options.map((option) => {
          const [id, label] =
            typeof option === 'string' ? [option, option] : option
          return (
            <option value={id} key={id}>
              {label}
            </option>
          )
        })}
      </select>
    </label>
  )
}
export function Input({
  name,
  label,
  value,
  type = 'text',
  required = false,
  placeholder,
  min,
}: {
  name: string
  label: string
  value?: string | number
  type?: string
  required?: boolean
  placeholder?: string
  min?: string
}) {
  return (
    <label className="field">
      {label}
      {required && (
        <span className="required" aria-hidden="true">
          {' '}
          *
        </span>
      )}
      <input
        type={type}
        name={name}
        defaultValue={value}
        required={required}
        placeholder={placeholder}
        min={min}
        step={type === 'number' ? 'any' : undefined}
      />
    </label>
  )
}
export function Text({
  name,
  label,
  value,
  required = false,
}: {
  name: string
  label: string
  value?: string
  required?: boolean
}) {
  return (
    <label className="field span">
      {label}
      {required && (
        <span className="required" aria-hidden="true">
          {' '}
          *
        </span>
      )}
      <textarea name={name} defaultValue={value} required={required} rows={4} />
    </label>
  )
}
export function Check({
  name,
  label,
  value = false,
}: {
  name: string
  label: string
  value?: boolean
}) {
  return (
    <label className="check">
      <input type="checkbox" name={name} defaultChecked={value} />
      {label}
    </label>
  )
}
export function useFilters() {
  const [params, set] = useSearchParams()
  return {
    params,
    set,
    apply(event: FormEvent<HTMLFormElement>) {
      event.preventDefault()
      const next = new URLSearchParams()
      const data = new FormData(event.currentTarget)
      for (const name of new Set(data.keys())) {
        const value = data.getAll(name).map(String).filter(Boolean).join(',')
        if (value) next.set(name, value)
      }
      set(next)
    },
  }
}
export function Pager({
  data,
  params,
  set,
}: {
  data?: Page<unknown>
  params: URLSearchParams
  set: (p: URLSearchParams) => void
}) {
  if (!data || data.total <= 15) return null
  function go(page: number) {
    const next = new URLSearchParams(params)
    next.set('page', String(page))
    set(next)
  }
  return (
    <div className="row pagination">
      <Button
        variant="secondary"
        disabled={data.page <= 1}
        onClick={() => go(data.page - 1)}
      >
        Previous
      </Button>
      <span>
        Page {data.page} of {Math.ceil(data.total / 15)}
      </span>
      <Button
        variant="secondary"
        disabled={data.page * 15 >= data.total}
        onClick={() => go(data.page + 1)}
      >
        Next
      </Button>
    </div>
  )
}
export function Save({ job }: { job: Job }) {
  const [saved, setSaved] = useState(!!job.saved),
    [busy, setBusy] = useState(false)
  const cache = useQueryClient()
  useEffect(() => setSaved(!!job.saved), [job._id, job.saved])
  return (
    <Button
      type="button"
      variant="secondary"
      aria-label={saved ? 'Remove saved job' : 'Save job'}
      aria-pressed={saved}
      disabled={busy || (!saved && !job.available) || !!job.application}
      onClick={async () => {
        const next = !saved
        setBusy(true)
        setSaved(next)
        try {
          await (next ? api.put : api.delete)('/saved-jobs/' + job._id)
          await cache.invalidateQueries({ queryKey: ['market'] })
          toast.success(next ? 'Job saved.' : 'Job removed from saved jobs.')
        } catch (error) {
          setSaved(!next)
          toast.error(message(error))
        } finally {
          setBusy(false)
        }
      }}
    >
      <Bookmark size={17} fill={saved ? 'currentColor' : 'none'} />
    </Button>
  )
}
export function Pay({ job }: { job: Job }) {
  if (
    !job.salaryVisible ||
    job.salaryMin === undefined ||
    job.salaryMax === undefined
  )
    return null
  const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })
  return (
    <span>
      {job.currency} {fmt.format(job.salaryMin)} – {fmt.format(job.salaryMax)} /{' '}
      {job.salaryPeriod.toLowerCase()}
    </span>
  )
}
export function CompanyMark({ job }: { job: Job }) {
  const [failed, setFailed] = useState(false)
  const base = import.meta.env.VITE_API_BASE || '/api/v1'
  return (
    <span className="company-mark" aria-hidden="true">
      {job.available && job.hasLogo && !failed ? (
        <img
          src={base + '/jobs/' + job._id + '/logo'}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        job.company.slice(0, 2).toUpperCase()
      )}
    </span>
  )
}
export function JobCard({
  job,
  canApply,
  query = '',
  onSelect,
  extra,
}: {
  job: Job
  canApply: boolean
  query?: string
  onSelect?: () => boolean
  extra?: ReactNode
}) {
  const href = '/app/find-jobs/' + job._id + query
  return (
    <article className="panel market-card">
      <div className="job-card-head">
        <CompanyMark job={job} />
        <div>
          <h3>
            <Link
              to={href}
              onClick={(event) => {
                if (
                  !event.ctrlKey &&
                  !event.metaKey &&
                  !event.shiftKey &&
                  !event.altKey &&
                  onSelect?.()
                )
                  event.preventDefault()
              }}
            >
              {job.title}
            </Link>
          </h3>
          <div className="inline job-company">
            {job.company}
            {job.verified && (
              <ShieldCheck size={16} aria-label="Verified employer" />
            )}
          </div>
        </div>
        <Save job={job} />
      </div>
      <div className="job-meta">
        <span>
          <MapPin size={15} />
          {job.city}, {job.country}
        </span>
        <span>
          <BriefcaseBusiness size={15} />
          {job.employment} · {job.mode}
        </span>
        <span>
          {job.minExperience}–{job.maxExperience} years
        </span>
      </div>
      <div className="job-meta">
        <Pay job={job} />
        <span>Closes {date(job.deadline)}</span>
      </div>
      <div className="inline job-tags">
        {[
          ...job.skills.slice(0, 4),
          ...(job.flexible ? ['Flexible hours'] : []),
          ...(job.returnToWork ? ['Return to work'] : []),
          ...(job.careerBreak ? ['Career break friendly'] : []),
          ...(job.minExperience === 0 ? ['Fresher friendly'] : []),
        ].map((skill, i) => (
          <span className="pill" key={skill + i}>
            {skill}
          </span>
        ))}
      </div>
      <div className="row job-footer">
        <small>
          {job.viewedAt
            ? 'Viewed ' + date(job.viewedAt)
            : job.publishedAt
              ? 'Posted ' + date(job.publishedAt)
              : ''}
        </small>
        <div className="inline">
          {extra}
          {job.application ? (
            <Link to={'/app/find-jobs/applications/' + job.application._id}>
              View application
            </Link>
          ) : job.available ? (
            canApply && (
              <Link
                className="button small"
                to={'/app/find-jobs/' + job._id + '/apply'}
              >
                Apply <ArrowUpRight size={14} />
              </Link>
            )
          ) : (
            <Badge status={job.status} />
          )}
        </div>
      </div>
    </article>
  )
}
export async function shareJob(job: Job) {
  const url = window.location.origin + '/app/find-jobs/' + job._id
  try {
    if (navigator.share) await navigator.share({ title: job.title, url })
    else {
      await navigator.clipboard.writeText(url)
      toast.success('Job link copied.')
    }
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError'))
      toast.error('Unable to share this job.')
  }
}
export const label = (value: string) => human(value)
