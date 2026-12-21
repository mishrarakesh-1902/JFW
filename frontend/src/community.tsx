import { Link } from 'react-router-dom'
import { Bell, Quote } from 'lucide-react'
import { api } from './lib.js'
import { Button, Badge } from './components/ui/button.js'
import {
  Async,
  Check,
  Heading,
  Input,
  Pager,
  Select,
  Text,
  date,
  label,
  useChange,
  useFilters,
  useMarket,
  type Page,
} from './market-ui.js'
type Story = {
  _id: string
  title: string
  content: string
  name: string
  designation?: string
  company?: string
  role: string
  rating?: number
  category: string
  status: string
  featured: boolean
  order: number
  hasPhoto?: boolean
  reason?: string
}
type Notice = {
  _id: string
  message: string
  link?: string
  readAt?: string
  createdAt: string
}
type Report = {
  _id: string
  reason: string
  description?: string
  status: string
  resolution?: string
  createdAt: string
  jobInfo?: { _id: string; title: string; company: string }
}
export function PublicStories() {
  const { data } = useMarket<Story[]>('/testimonials/published')
  if (!data?.length) return null
  const url = import.meta.env.VITE_API_BASE || '/api/v1'
  return (
    <section className="section shaded">
      <div className="wrap">
        <h2>Real Stories. Real Opportunities.</h2>
        <p>
          Discover how job seekers and employers are building meaningful careers
          and stronger teams.
        </p>
        <div className="three-col">
          {data.map((story) => (
            <article key={story._id} className="panel stack">
              <div className="row">
                <Quote size={20} />
                <span className="pill">{story.category}</span>
              </div>
              <h3>{story.title}</h3>
              <p className="preserve-lines">{story.content}</p>
              {story.rating && (
                <small aria-label={story.rating + ' out of 5 stars'}>
                  {'★'.repeat(story.rating)}
                  {'☆'.repeat(5 - story.rating)}
                </small>
              )}
              <div className="inline">
                {story.hasPhoto && (
                  <img
                    className="story-photo"
                    src={
                      url + '/testimonials/published/' + story._id + '/photo'
                    }
                    alt=""
                    loading="lazy"
                  />
                )}
                <div>
                  <strong>{story.name}</strong>
                  <small>
                    {[story.designation, story.company, label(story.role)]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
export function useNotices(enabled: boolean) {
  return useMarket<Page<Notice> & { unread: number }>(
    '/notifications',
    enabled,
    true,
  )
}
export function Notifications() {
  const { params, set } = useFilters(),
    change = useChange()
  const query = useMarket<Page<Notice> & { unread: number }>(
    '/notifications' + (params.size ? '?' + params : ''),
    true,
    true,
  )
  return (
    <div className="stack">
      <Heading
        title="Notifications"
        description={query.data ? query.data.unread + ' unread' : undefined}
        action={
          <Button
            variant="secondary"
            disabled={!query.data?.unread}
            onClick={() =>
              void change(() => api.patch('/notifications/read-all'))
            }
          >
            Mark all as read
          </Button>
        }
      />
      <div className="inline">
        <Button
          variant={params.get('unread') ? 'secondary' : 'primary'}
          onClick={() => set(new URLSearchParams())}
        >
          All
        </Button>
        <Button
          variant={params.get('unread') ? 'primary' : 'secondary'}
          onClick={() => set(new URLSearchParams({ unread: 'true' }))}
        >
          Unread
        </Button>
      </div>
      <Async pending={query.isPending} error={query.error}>
        {query.data?.items.length ? (
          query.data.items.map((item) => (
            <article className="panel row" key={item._id}>
              <div className="inline">
                <span className="icon-box">
                  <Bell size={16} />
                </span>
                <div>
                  {hasNotificationLink(item.link) ? (
                    <Link
                      onClick={() => {
                        if (!item.readAt)
                          void change(() =>
                            api.patch('/notifications/' + item._id + '/read'),
                          )
                      }}
                      to={item.link}
                    >
                      {item.message}
                    </Link>
                  ) : (
                    <strong>{item.message}</strong>
                  )}
                  <small>{date(item.createdAt)}</small>
                </div>
              </div>
              {!item.readAt && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    void change(() =>
                      api.patch('/notifications/' + item._id + '/read'),
                    )
                  }
                >
                  Mark read
                </Button>
              )}
            </article>
          ))
        ) : (
          <p className="panel">You’re all caught up.</p>
        )}
        <Pager data={query.data} params={params} set={set} />
      </Async>
    </div>
  )
}
export function hasNotificationLink(link?: string | null): link is string {
  return !!link && !['/app/job-reports', '/app/testimonials'].includes(link)
}

export function CommunityAdmin({ page }: { page: string }) {
  const reports = page === 'job-reports'
  const { params, set, apply } = useFilters(),
    change = useChange()
  const endpoint = '/admin/' + (reports ? 'job-reports' : 'testimonials')
  const query = useMarket<Page<Story | Report>>(endpoint + '?' + params)
  return (
    <div className="stack">
      <Heading title={reports ? 'Reported jobs' : 'Testimonials'} />
      <form className="panel filters" onSubmit={apply}>
        <Input name="q" label="Search" value={params.get('q') ?? undefined} />
        <Select
          name="status"
          label="Status"
          options={(reports
            ? ['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED']
            : [
                'PENDING_REVIEW',
                'CHANGES_REQUESTED',
                'APPROVED',
                'REJECTED',
                'PUBLISHED',
                'UNPUBLISHED',
              ]
          ).map((status) => [status, label(status)])}
          empty="Any status"
          value={params.get('status') ?? undefined}
        />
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
          query.data.items.map((item) => {
            const actions =
              'title' in item
                ? item.status === 'PENDING_REVIEW'
                  ? ['APPROVED', 'REJECTED', 'CHANGES_REQUESTED']
                  : item.status === 'APPROVED' || item.status === 'UNPUBLISHED'
                    ? ['PUBLISHED']
                    : item.status === 'PUBLISHED'
                      ? ['UNPUBLISHED']
                      : item.status === 'CHANGES_REQUESTED'
                        ? ['REJECTED']
                        : []
                : item.status === 'OPEN'
                  ? ['INVESTIGATING', 'RESOLVED', 'DISMISSED']
                  : item.status === 'INVESTIGATING'
                    ? ['RESOLVED', 'DISMISSED']
                    : []
            return (
              <article className="panel stack" key={item._id}>
                <div className="row">
                  <h3>{'title' in item ? item.title : item.reason}</h3>
                  <Badge status={item.status} />
                </div>
                {'title' in item ? (
                  <>
                    <p>
                      {item.name} · {item.category}
                    </p>
                    <p className="preserve-lines">{item.content}</p>
                  </>
                ) : (
                  <>
                    <p>{item.description}</p>
                    {item.jobInfo && (
                      <Link to={'/app/market-jobs/' + item.jobInfo._id}>
                        {item.jobInfo.title} · {item.jobInfo.company}
                      </Link>
                    )}
                    {item.resolution && <p>{item.resolution}</p>}
                  </>
                )}
                {actions.length > 0 && (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      const status = (
                          event.nativeEvent as SubmitEvent
                        ).submitter?.getAttribute('value'),
                        reason = new FormData(event.currentTarget).get('reason')
                      void change(
                        () =>
                          api.patch(
                            endpoint + '/' + item._id + '/status',
                            reports
                              ? { status, resolution: reason }
                              : { status, reason },
                          ),
                        'Decision saved.',
                      )
                    }}
                  >
                    <Text
                      name="reason"
                      label={reports ? 'Resolution' : 'Review reason'}
                    />
                    <div className="inline">
                      {actions.map((status) => (
                        <Button key={status} value={status} variant="secondary">
                          {label(status)}
                        </Button>
                      ))}
                    </div>
                  </form>
                )}
                {'title' in item && (
                  <form
                    className="inline"
                    onSubmit={(event) => {
                      event.preventDefault()
                      const f = new FormData(event.currentTarget)
                      void change(
                        () =>
                          api.patch(endpoint + '/' + item._id + '/featured', {
                            featured: f.has('featured'),
                            order: Number(f.get('order')),
                          }),
                        'Display settings saved.',
                      )
                    }}
                  >
                    <Check
                      name="featured"
                      label="Featured"
                      value={item.featured}
                    />
                    <Input
                      name="order"
                      label="Display order"
                      type="number"
                      value={item.order}
                    />
                    <Button variant="secondary">Save display settings</Button>
                  </form>
                )}
              </article>
            )
          })
        ) : (
          <p className="panel">No matching records.</p>
        )}
        <Pager data={query.data} params={params} set={set} />
      </Async>
    </div>
  )
}
