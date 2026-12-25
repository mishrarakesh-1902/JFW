import { useEffect, useState } from 'react'
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, message, type User } from './lib.js'
import { Brand } from './public.js'
import { Button } from './components/ui/button.js'
import { designations, minPasswordLength } from '../../shared/fields.js'
export function RolePage() {
  return (
    <>
      <div className="wrap public-nav">
        <Brand />
        <Link to="/login">Sign in</Link>
      </div>
      <main className="wrap roles">
        <h1>Choose how to get started</h1>
        <p>Set up your Jobs for Women account.</p>
        <div className="two-col">
          {[
            [
              'Job seeker',
              'Discover opportunities, build your professional profile, and take the next step in your career.',
              'job-seeker',
            ],
            [
              'Job poster',
              'Build your company profile and get ready to find qualified candidates.',
              'job-poster',
            ],
          ].map(([name, body, slug]) => (
            <Link to={'/signup/' + slug} className="panel role" key={slug}>
              <span className="icon-box">
                {slug === 'job-seeker' ? <UserRound /> : <Building2 />}
              </span>
              <h2>{name}</h2>
              <p>{body}</p>
              <strong>
                Continue as {name.toLowerCase()} <ArrowRight size={17} />
              </strong>
            </Link>
          ))}
        </div>
      </main>
    </>
  )
}
const formSchema = z.object({
  email: z.string(),
  password: z.string(),
  confirmPassword: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  phone: z.string(),
  referralSource: z.string(),
  referralOther: z.string(),
  company: z.string(),
  designation: z.string(),
  custom: z.string(),
  accept: z.boolean(),
  code: z.string(),
  role: z.string(),
})
type Form = z.infer<typeof formSchema>
const referralSources = [
  'Google search',
  'Instagram',
  'LinkedIn',
  'Facebook',
  'Friend or colleague',
  'College or training institute',
  'Advertisement',
  'Other',
]
export function AuthPage({ user }: { user?: User }) {
  const { pathname } = useLocation()
  const { role } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const cache = useQueryClient()
  const [error, setError] = useState('')
  const [visible, setVisible] = useState(false)
  const [resendAt, setResendAt] = useState(user?.resendAt ?? 0)
  const [clock, setClock] = useState(Date.now)
  const [correcting, setCorrecting] = useState(false)
  const [correctingBusy, setCorrectingBusy] = useState(false)
  const remaining = Math.max(
    0,
    Math.ceil((Math.max(resendAt, user?.resendAt ?? 0) - clock) / 1000),
  )
  useEffect(() => {
    if (!remaining) return
    const timer = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [remaining])
  function startCooldown(seconds: number) {
    const now = Date.now()
    setClock(now)
    setResendAt(now + seconds * 1000)
  }
  const [resending, setResending] = useState(false)
  const signup = pathname.startsWith('/signup/')
  const poster = role === 'job-poster'
  const verify = pathname === '/verify-email'
  const forgot = pathname === '/forgot-password'
  const reset = pathname === '/reset-password'
  const admin = pathname === '/admin/login'
  const login = !signup && !verify && !forgot && !reset
  const schema = formSchema.superRefine((values, ctx) => {
    const issue = (key: keyof Form, message: string) =>
      ctx.addIssue({ code: 'custom', path: [key], message })
    if (!verify && !z.email().safeParse(values.email.trim()).success)
      issue('email', 'Enter a valid email address.')
    if (signup || reset) {
      if (
        values.password.length < minPasswordLength ||
        new TextEncoder().encode(values.password).length > 72
      )
        issue('password', `Use at least ${minPasswordLength} characters and at most 72 bytes.`)
      if (values.password !== values.confirmPassword)
        issue('confirmPassword', 'Passwords must match.')
    }
    if (login && !values.password) issue('password', 'Enter your password.')
    if (verify && !/^\d{6}$/.test(values.code))
      issue('code', 'Enter the six-digit code.')
    if (signup) {
      for (const field of [
        'firstName',
        'lastName',
        ...(poster ? ['company', 'designation'] : []),
      ] as (keyof Form)[])
        if (!String(values[field]).trim())
          issue(field, 'This field is required.')
      if (poster && values.designation === 'Other' && !values.custom.trim())
        issue('custom', 'Enter your designation.')
      if (!/^[6-9]\d{9}$/.test(values.phone))
        issue('phone', 'Enter a valid 10-digit Indian mobile number.')
      if (!values.referralSource.trim())
        issue('referralSource', 'Please tell us how you heard about us.')
      if (values.referralSource === 'Other' && !values.referralOther.trim())
        issue('referralOther', 'Please tell us how you heard about us.')
      if (!values.accept)
        issue('accept', 'Accept the terms and privacy notice to continue.')
    }
  })
  const {
    register,
    setValue,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<Form>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    defaultValues: {
      email: params.get('email') ?? '',
      password: '',
      confirmPassword: '',
      firstName: '',
      lastName: '',
      phone: '',
      referralSource: '',
      referralOther: '',
      company: '',
      designation: '',
      custom: '',
      accept: false,
      code: '',
      role: admin ? 'ADMIN' : 'JOB_SEEKER',
    },
  })
  const field = (
    key: keyof Form,
    label: string,
    type = 'text',
    autocomplete?: string,
  ) => (
    <label className="field">
      {label}
      <input
        {...register(key)}
        type={type}
        autoComplete={autocomplete}
        aria-invalid={!!errors[key]}
      />
      {errors[key] && <small className="error">{errors[key]?.message}</small>}
    </label>
  )
  async function submit(data: Form) {
    setError('')
    try {
      const path = signup
        ? '/register/' + role
        : verify
          ? '/verify-email'
          : forgot
            ? '/forgot-password'
            : reset
              ? '/reset-password'
              : '/login'
      const body = {
        ...data,
        email: data.email.trim(),
        designation:
          data.designation === 'Other' ? data.custom : data.designation,
        referralSource:
          data.referralSource === 'Other'
            ? data.referralOther
            : data.referralSource,
        token: params.get('token'),
      }
      if (!poster) {
        delete (body as Partial<Form>).company
        delete (body as Partial<Form>).designation
      }
      const response = (await api.post('/auth' + path, body)).data
      if (response.data?.deliveryFailed) toast.error(response.message)
      else toast.success(response.message)
      if (response.data?.resendAfterSeconds)
        startCooldown(response.data.resendAfterSeconds)
      if (reset) {
        cache.removeQueries({ queryKey: ['session'] })
        nav('/login')
        return
      }
      if (forgot) return
      const account = response.data as User
      cache.clear()
      cache.setQueryData(['session'], account)
      const next = params.get('next')
      const destination =
        next && /^\/app\/(?!\/)[^\\]*$/.test(next) ? next : '/app'
      nav(
        account.verified
          ? account.role === 'ADMIN'
            ? '/admin/dashboard'
            : verify
              ? '/app/get-started'
              : destination
          : '/verify-email',
        { replace: true },
      )
    } catch (error) {
      setError(message(error))
    }
  }
  const heading = signup
    ? poster
      ? 'Create your recruiter account'
      : 'Create your candidate account'
    : verify
      ? 'Verify your email'
      : forgot
        ? 'Reset your password'
        : reset
          ? 'Choose a new password'
          : admin
            ? 'Administrator sign in'
            : 'Welcome back'
  if (signup && role !== 'job-seeker' && role !== 'job-poster')
    return <RolePage />
  return (
    <>
      <header className="wrap public-nav">
        <Brand />
        <Link to={signup ? '/signup' : '/'}>
          <ArrowLeft size={16} />{' '}
          {signup ? 'Choose a different role' : 'Back to home'}
        </Link>
      </header>
      <main className="auth-wrap">
        <div className="panel auth-card">
          <span className="icon-box">
            <ShieldCheck size={23} />
          </span>
          <h1>{heading}</h1>
          <p>
            {verify
              ? 'Enter the verification code for ' +
                (user?.email
                  ? user.email.replace(/^(.).*(@[^@]+)$/, '$1???$2')
                  : 'your email address') +
                '.'
              : signup
                ? 'Start with your contact details. You can build your profile after verifying your email.'
                : forgot
                  ? 'We’ll email a reset link if an account exists.'
                  : reset
                    ? 'Use a strong password you haven’t used before.'
                    : 'Sign in to your Jobs for Women workspace.'}
          </p>
          <form onSubmit={handleSubmit(submit)} noValidate>
            {signup && (
              <div className="two-col compact">
                {field('firstName', 'First name', 'text', 'given-name')}
                {field('lastName', 'Last name', 'text', 'family-name')}
              </div>
            )}
            {login && !admin && (
              <label className="field">
                Account type
                <select {...register('role')}>
                  <option value="JOB_SEEKER">Job seeker</option>
                  <option value="JOB_POSTER">Job poster</option>
                </select>
              </label>
            )}
            {!verify &&
              field(
                'email',
                signup && poster ? 'Work email' : 'Email address',
                'email',
                'email',
              )}
            {signup &&
              field('phone', 'Mobile number', 'tel', 'tel')}
            {signup && (
              <>
                <label className="field">
                  Where did you hear about us?
                  <select
                    {...register('referralSource')}
                    aria-invalid={!!errors.referralSource}
                  >
                    <option value="">Select an option</option>
                    {referralSources.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                  {errors.referralSource && (
                    <small className="error">{errors.referralSource.message}</small>
                  )}
                </label>
                {watch('referralSource') === 'Other' &&
                  field('referralOther', 'Please specify')}
              </>
            )}
            {signup && poster && (
              <>
                {field('company', 'Company or organization')}
                <label className="field">
                  Designation
                  <select {...register('designation')}>
                    <option value="">Select designation</option>
                    {designations.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                  {errors.designation && (
                    <small className="error">
                      {errors.designation.message}
                    </small>
                  )}
                </label>
                {watch('designation') === 'Other' &&
                  field('custom', 'Custom designation')}
              </>
            )}
            {(signup || login || reset) && (
              <>
                <label className="field">
                  Password
                  <span className="password-input">
                    <input
                      {...register('password')}
                      type={visible ? 'text' : 'password'}
                      autoComplete={login ? 'current-password' : 'new-password'}
                    />
                    <Button
                      type="button"
                      className="ghost"
                      aria-label={visible ? 'Hide password' : 'Show password'}
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                    </Button>
                  </span>
                  {errors.password && (
                    <small className="error">{errors.password.message}</small>
                  )}
                </label>
                {(signup || reset) && (
                  <>
                    <progress
                      value={Math.min(watch('password').length, 16)}
                      max={16}
                      aria-label="Password length"
                    />
                    {field(
                      'confirmPassword',
                      'Confirm password',
                      visible ? 'text' : 'password',
                      'new-password',
                    )}
                  </>
                )}
              </>
            )}
            {verify && (
              <label className="field">
                Verification code
                <input
                  {...register('code')}
                  className="verification-code"
                  maxLength={6}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  onPaste={(event) => {
                    const code = event.clipboardData
                      .getData('text')
                      .replace(/\D/g, '')
                    if (code.length !== 6) return
                    event.preventDefault()
                    setValue('code', code, { shouldValidate: true })
                  }}
                />
                {errors.code && (
                  <small className="error">{errors.code.message}</small>
                )}
              </label>
            )}
            {signup && (
              <>
                <label className="check">
                  <input type="checkbox" {...register('accept')} />
                  <span>
                    I agree to the{' '}
                    <Link to="/terms" target="_blank">
                      terms
                    </Link>{' '}
                    and{' '}
                    <Link to="/privacy" target="_blank">
                      privacy notice
                    </Link>
                    .
                  </span>
                </label>
                {errors.accept && (
                  <small className="error">{errors.accept.message}</small>
                )}
              </>
            )}
            {error && (
              <p className="error alert" role="alert">
                {error}
              </p>
            )}
            <Button disabled={isSubmitting} className="wide">
              {isSubmitting
                ? 'Please wait…'
                : verify
                  ? 'Verify email'
                  : signup
                    ? 'Create account'
                    : forgot
                      ? 'Send reset link'
                      : reset
                        ? 'Update password'
                        : 'Sign in'}{' '}
              <ArrowRight size={16} />
            </Button>
          </form>
          {verify && (
            <Button
              className="ghost wide"
              disabled={resending || remaining > 0}
              onClick={async () => {
                setResending(true)
                try {
                  const { data } = await api.post('/auth/resend-otp')
                  startCooldown(data.data.resendAfterSeconds)
                  setError('')
                  setValue('code', '')
                  toast.success('New code sent.')
                } catch (error) {
                  setError(message(error))
                } finally {
                  setResending(false)
                }
              }}
            >
              {resending ? 'Sending…' : 'Resend code'}
            </Button>
          )}
          {verify && user && (
            <div className="auth-links">
              <Button
                className="ghost"
                onClick={() => setCorrecting(!correcting)}
              >
                {correcting
                  ? 'Cancel email correction'
                  : 'Change email address'}
              </Button>
              {correcting && (
                <form
                  onSubmit={async (event) => {
                    event.preventDefault()
                    const data = new FormData(event.currentTarget)
                    setCorrectingBusy(true)
                    try {
                      const updated = await api.patch(
                        '/auth/verification-email',
                        Object.fromEntries(data),
                      )
                      cache.setQueryData(['session'], updated.data.data)
                      toast.success(updated.data.message)
                      setCorrecting(false)
                    } catch (error) {
                      toast.error(message(error))
                    } finally {
                      setCorrectingBusy(false)
                    }
                  }}
                >
                  <label className="field">
                    New email address
                    <input
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                    />
                  </label>
                  <label className="field">
                    Current password
                    <input
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required
                    />
                  </label>
                  <Button disabled={correctingBusy}>Update email</Button>
                </form>
              )}
            </div>
          )}
          {login && (
            <div className="auth-links">
              <Link to="/forgot-password">Forgot password?</Link>
              {!admin && <Link to="/signup">Create an account</Link>}
            </div>
          )}
          {signup && (
            <p className="auth-links">
              Already registered? <Link to="/login">Sign in</Link>
            </p>
          )}
        </div>
      </main>
    </>
  )
}
