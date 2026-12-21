import axios from 'axios'
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE || '/api/v1',
  withCredentials: true,
})
let refresh: Promise<unknown> | undefined
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config
    if (
      error.response?.status !== 401 ||
      !request ||
      request.retried ||
      /\/auth\/(login|refresh|logout|register)/.test(request.url)
    )
      throw error
    request.retried = true
    refresh ??= api.post('/auth/refresh').finally(() => {
      refresh = undefined
    })
    try {
      await refresh
    } catch (error) {
      window.dispatchEvent(new Event('session-expired'))
      throw error
    }
    return api(request)
  },
)
export async function get<T>(path: string): Promise<T> {
  return (await api.get(path)).data.data
}
export const message = (error: unknown) =>
  axios.isAxiosError(error)
    ? (error.response?.data?.message ??
      'Could not reach the service. Try again.')
    : error instanceof Error
      ? error.message
      : 'Something went wrong.'
export type User = {
  id: string
  firstName: string
  lastName: string
  email: string
  phone?: string
  role: 'JOB_SEEKER' | 'JOB_POSTER' | 'ADMIN'
  verified: boolean
  accountStatus: string
  settings?: {
    profileVisibility: string
    resumeVisibility: string
    emailNotifications: boolean
    inAppJobAlerts?: boolean
  }
  personalEmail?: boolean
  resendAt?: number
}
export type Asset = {
  id: string
  name: string
  kind: string
  size: number
  mime: string
}
export type Values = Record<string, unknown>
export type Profile = {
  submittedAt?: string
  reviewedAt?: string
  updatedAt?: string
  status: string
  step: number
  completion: number
  missing: string[]
  sections: Record<string, Values>
  assets: Asset[]
  reviewReason?: string
}
export const portalPath = (user: User) =>
  user.role === 'JOB_SEEKER' ? 'job-seeker' : 'job-poster'
export const human = (value: string) =>
  value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (letter) => letter.toUpperCase())
