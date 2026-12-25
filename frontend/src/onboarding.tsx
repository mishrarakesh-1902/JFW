import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  Pencil,
  UserRound,
  Building2,
  Check,
  CloudUpload,
  Download,
  FileText,
  Plus,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { sectionSchema, sectionsFor, type Field } from '../../shared/fields.js'
import {
  api,
  human,
  message,
  portalPath,
  type Asset,
  type Profile,
  type User,
  type Values,
} from './lib.js'
import { Button } from './components/ui/button.js'
import { ChoiceInput } from './choice-input.js'
import { citiesFor, languages, qualifications, skills, states } from './form-options.js'
const asText = (value: unknown) =>
  typeof value === 'number' || typeof value === 'string' ? String(value) : ''
function FieldInput({
  field,
  value,
  change,
  options = field.options,
}: {
  field: Field
  value: unknown
  change: (value: unknown) => void
  options?: readonly string[]
}) {
  const uid = useId()
  const [tag, setTag] = useState('')
  if (field.kind === 'checkbox')
    return (
      <label className="check">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => change(e.target.checked)}
        />
        {field.label}
      </label>
    )
  if (field.kind === 'group') {
    const rows = (value ?? []) as Values[]
    return (
      <fieldset className="repeat">
        <legend>{field.label}</legend>
        {rows.map((row, index) => (
          <div className="panel repeat-row" key={index}>
            <div className="row">
              <strong>
                {field.label} {index + 1}
              </strong>
              <Button
                type="button"
                className="ghost"
                aria-label={'Remove ' + field.label + ' ' + (index + 1)}
                onClick={() => change(rows.filter((_, i) => i !== index))}
              >
                <Trash2 size={17} />
              </Button>
            </div>
            <Fields
              fields={field.fields ?? []}
              values={row}
              change={(next) =>
                change(
                  rows.map((existing, i) => (i === index ? next : existing)),
                )
              }
            />
          </div>
        ))}
        <Button
          type="button"
          className="secondary"
          disabled={rows.length >= 30}
          onClick={() => change([...rows, {}])}
        >
          <Plus size={17} /> Add {field.label.toLowerCase()}
        </Button>
      </fieldset>
    )
  }
  if (field.kind === 'tags') {
    const selected = (value ?? []) as string[]
    const add = (entry: string) => {
      const next = entry.trim()
      if (next && !selected.includes(next) && selected.length < 50)
        change([...selected, next])
    }
    return (
      <div className="field">
        <label htmlFor={uid}>
          {field.label}
          {field.required && (
            <span className="required" aria-hidden="true">
              {' '}
              *
            </span>
          )}
        </label>
        {options && (
          <select
            aria-label={'Choose ' + field.label.toLowerCase()}
            value=""
            disabled={selected.length >= 50}
            onChange={(event) => {
              const next = event.target.value
              if (field.key === 'languages' && next === 'Other') return
              add(next)
            }}
          >
            <option value="">Choose {field.label.toLowerCase()}</option>
            {options.filter((item) => !selected.includes(item)).map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        )}
        <div className="tag-entry">
          <input
            id={uid}
            placeholder={field.key === 'languages' ? 'Enter another language' : 'Type a value'}
            maxLength={120}
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add(tag)
                setTag('')
              }
            }}
          />
          <Button type="button" className="secondary" onClick={() => {
            add(tag)
            setTag('')
          }}>
            {field.key === 'languages' ? 'Add language' : 'Add'}
          </Button>
        </div>
        {selected.length > 0 && (
          <div className="tags">
            {selected.map((item) => (
              <Button
                type="button"
                aria-label={'Remove ' + item}
                className="chip"
                key={item}
                onClick={() => change(selected.filter((tag) => tag !== item))}
              >
                {item} ×
              </Button>
            ))}
          </div>
        )}
      </div>
    )
  }
  if (field.kind === 'text' && options)
    return (
      <ChoiceInput
        label={field.label}
        options={options}
        required={field.required}
        maxLength={250}
        customOptionLabel={
          field.key === 'qualification' ? 'Enter another qualification' : undefined
        }
        value={asText(value)}
        onChange={(next) => change(next || undefined)}
      />
    )
  return (
    <label className={'field ' + (field.kind === 'textarea' ? 'span' : '')}>
      {field.label}
      {field.key === 'workExperience' ? ' (optional)' : ''}
      {field.required && (
        <span className="required" aria-hidden="true">
          {' '}
          *
        </span>
      )}
      {field.kind === 'select' ? (
        <select
          value={asText(value)}
          onChange={(e) => change(e.target.value || undefined)}
        >
          <option value="">Select an option</option>
          {field.options?.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      ) : field.kind === 'textarea' ? (
        <textarea
          rows={4}
          value={asText(value)}
          onChange={(e) => change(e.target.value || undefined)}
        />
      ) : (
        <>
          <input
            type={field.kind === 'phone' ? 'tel' : (field.kind ?? 'text')}
            required={field.required}
            placeholder={field.key === 'website' ? 'https://example.com' : undefined}
            min={field.kind === 'number' ? 0 : undefined}
            step={field.kind === 'number' ? 'any' : undefined}
            value={asText(value)}
            onChange={(e) =>
              change(
                !e.target.value
                  ? undefined
                  : field.kind === 'number'
                    ? e.target.valueAsNumber
                    : e.target.value,
              )
            }
          />
        </>
      )}
    </label>
  )
}
const profilePrompts: Record<string, string> = {
  name: 'Please enter your full name.',
  phone: 'Please enter a valid 10-digit Indian mobile number.',
  state: 'Please select your state.',
  city: 'Please select your city.',
  skills: 'Please add at least one skill.',
  qualification: 'Please select your qualification.',
  languages: 'Please add at least one language.',
  designation: 'Please select your designation.',
  contact: 'Please select your preferred contact method.',
  displayName: 'Please enter your company name.',
  industry: 'Please select your industry.',
  website: 'Please enter your company website or LinkedIn profile URL, starting with https:// or http://.',
}

function Fields({
  fields,
  values,
  errors = {},
  change,
}: {
  fields: Field[]
  values: Values
  errors?: Record<string, string>
  change: (next: Values) => void
}) {
  const options: Record<string, readonly string[]> = {
    state: states,
    city: citiesFor(asText(values.state)),
    qualification: qualifications,
    skills,
    languages,
  }
  return (
    <div className="form-grid">
      {fields.map((field) => (
        <div key={field.key} className={field.kind === 'textarea' || field.kind === 'group' ? 'span' : 'min-w-0'}
          data-profile-error={errors[field.key] ? true : undefined}>
          <FieldInput
            key={field.key === 'city' ? 'city:' + asText(values.state) : field.key}
            field={field}
            options={options[field.key] ?? field.options}
            value={values[field.key]}
            change={(value) => change({
              ...values,
              ...(field.key === 'state' && value !== values.state ? { city: undefined } : {}),
              [field.key]: value,
            })}
          />
          {errors[field.key] && <small className="error" role="alert">{errors[field.key]}</small>}
        </div>
      ))}
    </div>
  )
}

export async function privateFile(path: string, asset: Asset, preview = false) {
  try {
    const response = await api.get(path, { responseType: 'blob' })
    const url = URL.createObjectURL(response.data)
    const link = document.createElement('a')
    link.href = url
    if (preview) {
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
    } else link.download = asset.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch (error) {
    toast.error(message(error))
  }
}
export function Upload({
  path,
  kind,
  assets,
  reload,
}: {
  path: string
  kind: string
  assets: Asset[]
  reload: () => Promise<unknown>
}) {
  const [progress, setProgress] = useState<number | null>(null)
  const [hover, setHover] = useState(false)
  const matched = assets.filter((x) => x.kind === kind)
  const extensions =
    kind === 'resume'
      ? '.pdf'
      : kind === 'document'
        ? '.pdf,.png,.jpg,.jpeg'
        : '.png,.jpg,.jpeg'
  async function send(file?: File) {
    if (!file || progress !== null) return
    if (file.size > (kind === 'document' ? 10 : 5) * 1024 * 1024) {
      toast.error('This file exceeds the size limit.')
      return
    }
    const body = new FormData()
    body.append('file', file)
    setProgress(0)
    try {
      await api.post(path, body, {
        onUploadProgress: (e) =>
          setProgress(Math.round(100 * (e.progress ?? 0))),
      })
      await reload()
      toast.success('File uploaded.')
    } catch (error) {
      toast.error(message(error))
    } finally {
      setProgress(null)
    }
  }
  return (
    <div className="upload">
      <label
        className={'dropzone ' + (hover ? 'hover' : '')}
        onDragOver={(event) => {
          event.preventDefault()
          setHover(true)
        }}
        onDragLeave={() => setHover(false)}
        onDrop={(event) => {
          event.preventDefault()
          setHover(false)
          void send(event.dataTransfer.files[0])
        }}
      >
        <CloudUpload size={32} />
        <strong>
          {matched.length && kind !== 'document'
            ? 'Replace file'
            : 'Choose a file'}{' '}
          or drag it here
        </strong>
        <small>
          {extensions} · up to {kind === 'document' ? 10 : 5} MB
        </small>
        <input
          aria-label={'Upload ' + kind}
          type="file"
          accept={extensions}
          disabled={progress !== null}
          onChange={(event) => {
            void send(event.target.files?.[0])
            event.target.value = ''
          }}
        />
      </label>
      {progress !== null && (
        <progress max={100} value={progress} aria-label="Upload progress" />
      )}
      {matched.map((asset) => (
        <div className="file-row" key={asset.id}>
          <FileText size={19} />
          <span>
            <strong>{asset.name}</strong>
            <small>{Math.ceil(asset.size / 1024)} KB</small>
          </span>
          {kind === 'resume' && (
            <Button
              type="button"
              className="ghost"
              aria-label="Download resume"
              onClick={() => void privateFile(path, asset)}
            >
              <Download size={17} />
            </Button>
          )}
          {['document', 'resume'].includes(kind) && (
            <Button
              type="button"
              className="ghost"
              aria-label="Remove file"
              onClick={async () => {
                if (!confirm('Remove this file?')) return
                try {
                  await api.delete(
                    path + (kind === 'document' ? '/' + asset.id : ''),
                  )
                  await reload()
                  toast.success('File removed.')
                } catch (error) {
                  toast.error(message(error))
                }
              }}
            >
              <Trash2 size={17} />
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}
export function Summary({
  values,
  fields,
  showTags = false,
}: {
  showTags?: boolean
  values: Values
  fields: Field[]
}) {
  const entries = fields.filter((field) => values[field.key] !== undefined)
  if (!entries.length) return <p className="muted">No details saved.</p>
  return (
    <dl className="summary-grid">
      {entries.map((field) => {
        const value = values[field.key]
        return (
          <div className={field.kind === 'group' ? 'span' : ''} key={field.key}>
            <dt>{field.label}</dt>
            <dd>
              {field.kind === 'group'
                ? (value as Values[]).map((entry, index) => (
                    <Summary
                      values={entry}
                      fields={field.fields ?? []}
                      key={index}
                    />
                  ))
                : Array.isArray(value)
                  ? showTags && field.kind === 'tags'
                    ? <span className="review-tags">{value.map((tag, i) => <span key={i}>{tag}</span>)}</span>
                    : value.join(', ')
                  : typeof value === 'boolean'
                    ? value
                      ? 'Yes'
                      : 'No'
                    : field.key === 'minimum' &&
                        values.currency === 'INR' &&
                        values.period === 'Annual'
                      ? asText(value) +
                        ' INR (' +
                        Number(value) / 100000 +
                        ' LPA)'
                      : asText(value)}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
export function Onboarding({
  user,
  profile,
  reload,
  onDone,
}: {
  user: User
  profile: Profile
  reload: () => Promise<unknown>
  onDone: () => void
}) {
  const steps = sectionsFor(user.role)
  const path = '/' + portalPath(user)
  const [step, setStep] = useState(() => {
    const next = steps.findIndex((item) => profile.missing.includes(item.id))
    return next < 0 ? 0 : next
  })
  const [changes, setChanges] = useState<Record<string, Values>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const section = steps[step]
  const reviewing = section.id === 'review'
  const resume = profile.assets.find(asset => asset.kind === 'resume')
  const defaults: Record<string, Values> = {
    personal: {
      name: user.firstName + ' ' + user.lastName,
      phone: user.phone?.replace(/^\+91/, ''),
    },
    recruiter: {
      name: user.firstName + ' ' + user.lastName,
    },
  }
  const values = changes[section.id] ?? {
    ...defaults[section.id],
    ...Object.fromEntries(
      Object.entries(profile.sections[section.id] ?? {}).filter(
        ([, value]) => value != null,
      ),
    ),
  }
  async function save(event: { preventDefault: () => void }, draft = false) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setFieldErrors({})
    try {
      if (section.fields.length) {
        const payload = Object.fromEntries(
          Object.entries(values).filter(
            ([key, value]) =>
              section.fields.some((field) => field.key === key) &&
              value !== undefined,
          ),
        )
        const parsed = sectionSchema(section.fields, !draft).safeParse(payload)
        if (!parsed.success) {
          const errors: Record<string, string> = {}
          for (const issue of parsed.error.issues) {
            const field = section.fields.find(item => item.key === issue.path[0])
            if (!field) continue
            errors[field.key] = issue.code === 'too_big'
              ? `Please limit ${field.label.toLowerCase()} to ${issue.maximum} ${issue.origin === 'array' ? 'items' : 'characters'}.`
              : profilePrompts[field.key] ?? `Please check ${field.label.toLowerCase()}.`
          }
          setFieldErrors(errors)
          requestAnimationFrame(() => {
            const first = document.querySelector('[data-profile-error]')
            first?.scrollIntoView({ block: 'center' })
            first?.querySelector<HTMLElement>('select, input, textarea')?.focus({ preventScroll: true })
          })
          return
        }
        await api.patch(path + '/profile/' + section.id, payload)
      }
      if (section.id === 'review' && !draft) {
        await api.post(path + '/profile/submit')
        await reload()
        toast.success('Profile submitted for review.')
        onDone()
        return
      }
      await reload()
      if (draft) toast.success('Draft saved.')
      else setStep(Math.min(step + 1, steps.length - 1))
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="onboard">
      <aside className="panel steps">
        <strong>Profile setup</strong>
        <progress
          max={100}
          value={profile.completion}
          aria-label="Profile completion"
        />
        <small>{profile.completion}% complete</small>
        {steps.map((item, i) => (
          <Button
            type="button"
            className={step === i ? 'step active' : 'step'}
            key={item.id}
            onClick={() => {
              setStep(i)
              setError('')
              setFieldErrors({})
            }}
            aria-current={step === i ? 'step' : undefined}
          >
            <span>
              {profile.missing.includes(item.id) ? i + 1 : <Check size={14} />}
            </span>
            {item.title}
          </Button>
        ))}
      </aside>
      <section className={reviewing ? 'panel step-content profile-review' : 'panel step-content'}>
        {reviewing && <Link className="review-home" to="/app"><ArrowLeft size={15} /> Back to dashboard</Link>}
        <div className="eyebrow">
          STEP {step + 1} OF {steps.length}
        </div>
        <h1>{section.title}</h1>
        {!reviewing && <Link to="/app">Back to dashboard</Link>}
        {profile.reviewReason && (
          <p className="alert">{profile.reviewReason}</p>
        )}
        {['personal', 'recruiter'].includes(section.id) && (
          <label className="field">
            Verified email (read-only)
            <input value={user.email} readOnly />
          </label>
        )}
        {section.id === 'resume' && (
          <>
            <h2>
              Upload resume{' '}
              <span className="required" aria-hidden="true">
                *
              </span>
            </h2>
            <p>Upload a resume for review. Your document is kept private.</p>
            <Upload
              path={path + '/resume'}
              kind="resume"
              assets={profile.assets}
              reload={reload}
            />
          </>
        )}
        {section.id === 'review' && (
          <>
            <p className="review-intro">
              Check your details and make any changes before submitting your profile for verification.
            </p>
            {steps.slice(0, -1).map((item, index) => (
              <div className="review-box" key={item.id}>
                <div className="row">
                  <h2>
                    {item.id === 'resume' ? <FileText size={19} /> : item.id === 'organization' ? <Building2 size={19} /> : <UserRound size={19} />}
                    {item.title}
                  </h2>
                  <Button className="ghost" aria-label={'Edit ' + item.title} onClick={() => {
                    setError('')
                    setStep(index)
                  }}>
                    <Pencil size={14} /> Edit
                  </Button>
                </div>
                {profile.missing.includes(item.id) && item.id !== 'resume' && (
                  <small className="error">Select Edit to complete the required fields.</small>
                )}
                {item.id === 'resume' ? (
                  resume ? (
                    <div className="review-file">
                      <span>PDF</span>
                      <div>{resume.name}<small>{Math.ceil(resume.size / 1024)} KB</small></div>
                    </div>
                  ) : <p className="error">Select Edit to upload your resume.</p>
                ) : (
                  <Summary showTags fields={item.fields} values={profile.sections[item.id] ?? {}} />
                )}
              </div>
            ))}
            {user.role === 'JOB_POSTER' && (
              <p>
                <Link to="/terms">Read the terms of use</Link>
              </p>
            )}
          </>
        )}
        <form onSubmit={(event) => void save(event)} noValidate>
          <Fields
            fields={section.fields}
            values={values}
            errors={fieldErrors}
            change={(next) => {
              setChanges({ ...changes, [section.id]: next })
              setFieldErrors(Object.fromEntries(Object.entries(fieldErrors).filter(([key]) => values[key] === next[key])))
            }}
          />
          {error && (
            <p className="alert error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <Button
              type="button"
              className="ghost"
              disabled={step === 0 || busy}
              onClick={() => {
                setStep(step - 1)
                setError('')
                setFieldErrors({})
              }}
            >
              Back
            </Button>
            <Button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={(event) => void save(event, true)}
            >
              Save draft
            </Button>
            <Button disabled={busy}>
              {busy
                ? 'Saving…'
                : section.id === 'review'
                  ? 'Submit for verification'
                  : 'Save and continue'}
            </Button>
          </div>
        </form>
      </section>
    </div>
  )
}
export function Status({
  profile,
  reload,
}: {
  profile: Profile
  reload: () => Promise<unknown>
}) {
  return (
    <section className="panel status-page">
      <span className="icon-box">
        <FileText />
      </span>
      <h1>{human(profile.status)}</h1>
      <p>
        {profile.status === 'PENDING_REVIEW'
          ? 'Your profile is with our team. You’ll see the decision here.'
          : profile.status === 'APPROVED'
            ? 'Your administrator review is complete.'
            : profile.reviewReason ||
              'Review your profile details before submitting.'}
      </p>
      <progress
        max={100}
        value={profile.completion}
        aria-label="Profile completion"
      />
      {profile.submittedAt && (
        <p>Submitted {new Date(profile.submittedAt).toLocaleDateString()}</p>
      )}
      {profile.reviewedAt && (
        <p>Reviewed {new Date(profile.reviewedAt).toLocaleDateString()}</p>
      )}
      <div className="form-actions">
        <Button onClick={() => void reload()}>Refresh status</Button>
        {profile.status === 'APPROVED' && (
          <Link to="/app">Continue to dashboard</Link>
        )}
        {['CHANGES_REQUESTED', 'DRAFT', 'NOT_STARTED'].includes(
          profile.status,
        ) && <Link to="/app/profile">Edit and resubmit profile</Link>}
        {import.meta.env.VITE_SUPPORT_EMAIL && (
          <a href={'mailto:' + import.meta.env.VITE_SUPPORT_EMAIL}>
            Contact support
          </a>
        )}
      </div>
    </section>
  )
}
