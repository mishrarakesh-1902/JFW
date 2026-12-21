import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BriefcaseBusiness, CalendarDays, FileText, UsersRound } from 'lucide-react'
import { Button } from './components/ui/button.js'
import { get, human, message } from './lib.js'

type AnalyticsRow = { _id: string | null; count: number }

const charts = [
  { key: 'roles', title: 'Registrations by role', unit: 'registrations' },
  { key: 'registrations', title: 'Registrations over time', unit: 'registrations' },
  { key: 'stages', title: 'Current application stages', unit: 'applications', totalFrom: 'submissions' },
  { key: 'funnel', title: 'Hiring milestones', unit: 'milestones', note: 'An application can reach multiple milestones.' },
  { key: 'publications', title: 'Monthly job publications', unit: 'publications' },
  { key: 'categories', title: 'Published jobs by category', unit: 'jobs', totalFrom: 'publications' },
  { key: 'employment', title: 'Published jobs by employment type', unit: 'jobs' },
  { key: 'modes', title: 'Published jobs by work mode', unit: 'jobs' },
  { key: 'submissions', title: 'Monthly applications', unit: 'applications' },
  { key: 'approvals', title: 'Current profile review states', unit: 'profiles' },
  { key: 'companies', title: 'Monthly company registrations', unit: 'companies' },
]
const colors = [
  'var(--brand)', '#b94f74', '#167d71', '#bb732f', '#8d55a6', '#547d42',
  '#ad6559', '#3f7190', '#c68924', '#66356f', '#367a81', '#a64655',
]
const number = new Intl.NumberFormat()
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })
const month = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

function sliceLabel(value: string | null) {
  if (!value) return 'Unspecified'
  if (/^\d{4}-\d{2}$/.test(value)) return month.format(new Date(value + '-01'))
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return day.format(new Date(value))
  return value.includes('_') ? human(value) : value
}

const sum = (rows: AnalyticsRow[] = []) => rows.reduce((total, row) => total + row.count, 0)

function AnalyticsPie({
  chart,
  rows,
  total,
}: {
  chart: (typeof charts)[number]
  rows: AnalyticsRow[]
  total: number
}) {
  const [selected, setSelected] = useState<string>()
  const remainder = total - sum(rows)
  const slices = [
    ...rows.map((row) => ({ id: JSON.stringify(row._id), label: sliceLabel(row._id), count: row.count })),
    ...(remainder > 0 ? [{ id: 'remainder', label: 'Other results', count: remainder }] : []),
  ]
  const active = slices.find((slice) => slice.id === selected)
  let angle = 0
  const stops = slices.flatMap(({ id, count }, index) => {
    if (!count) return []
    const start = angle
    angle += count / total * 360
    const color = !active || active.id === id ? colors[index % colors.length] : 'var(--line)'
    return [`${color} ${start}deg ${angle}deg`]
  })
  return (
    <article className="panel analytics-card">
      <header>
        <h2>{chart.title}</h2>
        {chart.note && <p>{chart.note}</p>}
      </header>
      <div className="analytics-card-body">
        <div
          className="analytics-pie"
          role="img"
          aria-label={`${chart.title}, pie chart showing ${number.format(total)} ${chart.unit}`}
          style={total > 0 ? { background: `conic-gradient(${stops.join(', ')})` } : undefined}
        >
          <div className="analytics-pie-center" aria-hidden="true">
            <strong>{number.format(active?.count ?? total)}</strong>
            <span>{active && total ? percent.format(active.count / total) + ' of total' : chart.unit}</span>
          </div>
        </div>
        {total > 0 ? (
          <ul className="analytics-legend" aria-label={chart.title + ' breakdown'}>
            {slices.map(({ id, label, count }, index) => (
              <li key={id}>
                <button
                  type="button"
                  disabled={count === 0}
                  aria-pressed={selected === id}
                  onClick={() => setSelected(selected === id ? undefined : id)}
                >
                  <span
                    className="analytics-swatch"
                    style={{ backgroundColor: colors[index % colors.length] }}
                    aria-hidden="true"
                  />
                  <span className="analytics-slice-label">{label}</span>
                  <strong>{number.format(count)}</strong>
                  <span className="analytics-share">{percent.format(count / total)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="analytics-empty">No activity in this period.</p>}
      </div>
    </article>
  )
}

export function PlatformAnalytics() {
  const [period, setPeriod] = useState('30')
  const [parameters, setParameters] = useState(new URLSearchParams({ days: '30' }))
  const report = useQuery({
    queryKey: ['admin', 'analytics', parameters.toString()],
    queryFn: () => get<Record<string, AnalyticsRow[]>>('/admin/analytics?' + parameters),
  })
  const from = parameters.get('from')
  const to = parameters.get('to')
  const dateRange = from && to
    ? day.format(new Date(from)) + ' – ' + day.format(new Date(to))
    : 'Last ' + parameters.get('days') + ' days'
  const stats = [
    { key: 'registrations', label: 'New accounts', Icon: UsersRound },
    { key: 'publications', label: 'Job publications', Icon: BriefcaseBusiness },
    { key: 'submissions', label: 'Applications', Icon: FileText },
  ]
  const data = report.data
  return (
    <section className="analytics-page">
      <header className="analytics-header">
        <div>
          <h1>Platform analytics</h1>
          <p>Track registrations, job activity, and hiring across the platform.</p>
        </div>
        <div className="analytics-period"><CalendarDays size={16} aria-hidden="true" />{dateRange}</div>
      </header>
      <form className="panel analytics-filters" onSubmit={(event) => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        const next = period === 'custom'
          ? new URLSearchParams({ from: String(values.get('from')), to: String(values.get('to')) })
          : new URLSearchParams({ days: period })
        setParameters(next)
      }}>
        <label className="field">Reporting period
          <select value={period} onChange={(event) => setPeriod(event.target.value)}>
            {[7, 30, 90, 365].map((days) => <option key={days} value={days}>Last {days} days</option>)}
            <option value="custom">Custom date range</option>
          </select>
        </label>
        {period === 'custom' && (
          <>
            <label className="field">Start date <input name="from" type="date" defaultValue={from ?? ''} required /></label>
            <label className="field">End date <input name="to" type="date" defaultValue={to ?? ''} required /></label>
          </>
        )}
        <Button>Apply dates</Button>
      </form>
      {report.isPending && <div className="skeleton loading" role="status" aria-label="Loading analytics" />}
      {report.error && (
        <div className="panel analytics-empty">
          <p role="alert">{message(report.error)}</p>
          <Button variant="secondary" onClick={() => void report.refetch()}>Retry</Button>
        </div>
      )}
      {data && (
        <>
          <div className="analytics-totals">
            {stats.map(({ key, label, Icon }) => (
              <article className="panel analytics-total" key={key}>
                <Icon size={21} aria-hidden="true" />
                <div>
                  <p>{label}</p>
                  <strong>{number.format(sum(data[key]))}</strong>
                </div>
              </article>
            ))}
          </div>
          <div className="analytics-grid" key={parameters.toString()}>
            {charts.map((chart) => {
              const rows = data[chart.key] ?? []
              const total = chart.totalFrom ? sum(data[chart.totalFrom]) : sum(rows)
              return <AnalyticsPie key={chart.key} chart={chart} rows={rows} total={total} />
            })}
          </div>
        </>
      )}
    </section>
  )
}
