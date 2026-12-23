import { resumePdf } from '../tests/resume.js'
import { test, expect } from '@playwright/test'
import { createHmac } from 'node:crypto'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import {
  User,
  EmailVerificationChallenge,
  Organization,
  RecruiterProfile,
  JobSeekerProfile,
} from '../backend/server/models.js'
import type { JobInput } from '../shared/marketplace.js'
import { JobApplication } from '../backend/server/market-models.js'
const origin = 'http://localhost:' + (process.env.JFW_TEST_WEB_PORT ?? '4173')
const address = 'browser-candidate@example.com'

test('a published job travels from recruiter to candidate tracker and back to the applicant queue', async ({
  browser,
}) => {
  test.setTimeout(60_000)
  const password = 'market-browser-password'
  const passwordHash = await bcrypt.hash(password, 4)
  const recruiter = await User.create({
    firstName: 'Recruiter',
    lastName: 'Test',
    email: 'market-recruiter@example.com',
    role: 'JOB_POSTER',
    verifiedAt: new Date(),
    passwordHash,
  })
  const candidate = await User.create({
    firstName: 'Candidate',
    lastName: 'Test',
    email: 'market-seeker@example.com',
    phone: '+919876543210',
    role: 'JOB_SEEKER',
    verifiedAt: new Date(),
    passwordHash,
  })
  const administrator = await User.create({
    firstName: 'Administrator',
    lastName: 'Test',
    email: 'market-admin@example.com',
    role: 'ADMIN',
    verifiedAt: new Date(),
    passwordHash,
  })
  const org = await Organization.create({
    status: 'APPROVED',
    details: { displayName: 'Browser Studio' },
  })
  await RecruiterProfile.create({
    user: recruiter.id,
    organization: org.id,
    status: 'APPROVED',
  })
  await JobSeekerProfile.create({ user: candidate.id })
  const hiring = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1366, height: 900 },
  })
  const seeking = await browser.newContext({
    baseURL: origin,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  const reviewing = await browser.newContext({ baseURL: origin })
  try {
    for (const [context, user] of [
      [hiring, recruiter],
      [seeking, candidate],
      [reviewing, administrator],
    ] as const) {
      const response = await context.request.post('/api/v1/auth/login', {
        headers: { Origin: origin },
        data: { email: user.email, role: user.role, password },
      })
      expect(response.status()).toBe(200)
    }
    const input: JobInput = {
      title: 'Browser Operations Associate',
      category: 'Operations',
      industry: 'Consulting',
      department: 'Operations',
      description: 'Support operations and prepare weekly project reports.',
      responsibilities: [],
      qualifications: [],
      skills: ['Reporting'],
      preferredSkills: [],
      benefits: [],
      minExperience: 0,
      maxExperience: 2,
      employment: 'Full-time',
      mode: 'Remote',
      level: 'Entry-level',
      country: 'India',
      state: 'Maharashtra',
      city: 'Pune',
      vacancies: 1,
      salaryVisible: false,
      currency: 'INR',
      salaryPeriod: 'Annual',
      deadline: new Date(Date.now() + 86400000).toISOString(),
      questions: [],
      coverRequired: false,
      returnToWork: false,
      flexible: true,
      careerBreak: false,
    }
    const draft = await hiring.request.post('/api/v1/recruiter/jobs', {
      headers: { Origin: origin },
      data: input,
    })
    expect(draft.status()).toBe(201)
    const jobId = (await draft.json()).data._id as string
    for (const context of [hiring, seeking]) {
      expect((await context.request.get('/api/v1/notifications')).status()).toBe(403)
    }
    expect((await reviewing.request.get('/api/v1/notifications')).status()).toBe(200)
    const poster = await hiring.newPage()
    await poster.goto('/app/analytics')
    await expect(poster).toHaveTitle('Jobs for Women')
    await expect(poster).toHaveURL(origin + '/app')
    await expect(poster.locator('.sidebar .brand-mark img')).toHaveJSProperty('naturalWidth', 2000)
    await expect(poster.getByRole('link', { name: 'Hiring analytics' })).toHaveCount(0)
    await poster.goto('/app/hiring-analytics')
    await expect(poster).toHaveURL(origin + '/app')
    await poster.goto('/app/notifications')
    await expect(poster).toHaveURL(origin + '/app')
    await expect(poster.getByRole('link', { name: 'Notifications', exact: true })).toHaveCount(0)
    await expect(poster.getByRole('banner').getByLabel(/^Notifications/)).toHaveCount(0)
    await poster.goto('/app/testimonials')
    await expect(poster).toHaveURL(origin + '/app')
    await expect(poster.getByRole('link', { name: 'Share your experience' })).toHaveCount(0)
    await poster.goto('/app/jobs/' + jobId)
    const deadline = poster.getByLabel('Application deadline')
    const savedDeadline = await deadline.inputValue()
    await deadline.fill('2000-01-01T12:00')
    expect(await deadline.evaluate((input: HTMLInputElement) => input.validity.rangeUnderflow)).toBe(true)
    await deadline.fill(savedDeadline)
    // Discard the date edit so approval uses the persisted draft.
    await poster.reload()
    await expect(deadline).toHaveValue(savedDeadline)
    await expect(poster.getByRole('combobox', { name: 'Country' })).toHaveValue('India')
    await expect(poster.getByRole('combobox', { name: 'State' })).toHaveValue('Maharashtra')
    await expect(poster.getByRole('combobox', { name: 'City' })).toHaveValue('Pune')
    await poster
      .getByRole('button', { name: 'Submit for approval' })
      .click()
    await expect(poster.getByText('pending approval', { exact: true })).toBeVisible()
    expect((await seeking.request.get('/api/v1/jobs/' + jobId)).status()).toBe(404)
    const adminPage = await reviewing.newPage()
    await adminPage.goto('/app/users')
    await expect(adminPage).toHaveTitle('Jobs for Women')
    await expect(adminPage.getByRole('heading', { name: 'Account management' })).toBeVisible()
    await expect(adminPage.locator('.sidebar .brand-mark img')).toHaveJSProperty('naturalWidth', 2000)
    const accountViews = adminPage.getByRole('group', { name: 'Account management views' })
    await expect(accountViews.getByRole('button', { name: 'All accounts' })).toHaveAttribute('aria-pressed', 'true')
    await expect(adminPage.getByRole('link', { name: 'Candidate Test' })).toBeVisible()
    await expect(adminPage.getByRole('link', { name: 'Recruiter Test' })).toBeVisible()
    await accountViews.getByRole('button', { name: 'Job seekers' }).click()
    await expect(adminPage).toHaveURL('/app/users?view=job-seekers')
    await expect(adminPage.getByRole('link', { name: 'Candidate Test' })).toBeVisible()
    await expect(adminPage.getByRole('link', { name: 'Recruiter Test' })).toHaveCount(0)
    await adminPage.goto('/app/job-posters')
    await expect(adminPage).toHaveURL('/app/users?view=job-posters')
    await expect(adminPage.getByRole('link', { name: 'Recruiter Test' })).toBeVisible()
    await expect(adminPage.getByRole('link', { name: 'Candidate Test' })).toHaveCount(0)
    await accountViews.getByRole('button', { name: 'Companies' }).click()
    await adminPage.getByLabel('Company name').fill('Browser Studio')
    await adminPage.getByRole('button', { name: 'Search' }).click()
    const companyResultsUrl = '/app/users?view=organizations&search=Browser+Studio'
    await expect(adminPage).toHaveURL(companyResultsUrl)
    await adminPage.getByRole('link', { name: 'Browser Studio' }).click()
    await adminPage.getByRole('link', { name: 'Back to accounts' }).click()
    await expect(adminPage).toHaveURL(companyResultsUrl)
    await expect(adminPage.getByLabel('Company name')).toHaveValue('Browser Studio')
    await adminPage.goto('/app/hiring-analytics')
    await expect(adminPage.getByRole('heading', { name: 'Hiring analytics' })).toBeVisible()
    await expect(adminPage.getByRole('link', { name: 'View applications' })).toHaveAttribute('href', '/app/market-applications')
    expect((await hiring.request.get('/api/v1/admin/jobs/stats')).status()).toBe(403)
    await adminPage.goto('/app/job-approvals')
    await adminPage.getByRole('banner').getByLabel(/^Notifications/).click()
    await adminPage.getByRole('link', { name: 'View notifications' }).click()
    await expect(adminPage.getByRole('heading', { name: 'Notifications' })).toBeVisible()
    await adminPage.goto('/app/job-approvals')
    await adminPage.getByRole('link', { name: input.title }).click()
    const listing = adminPage.locator('.listing-review')
    await expect(listing.getByRole('heading', { name: input.title })).toBeVisible()
    await expect(listing.getByText('Pune, Maharashtra, India')).toBeVisible()
    await expect(listing.getByText('0–2 years')).toBeVisible()
    await expect(listing.getByText('Reporting')).toBeVisible()
    await expect(listing.getByText('Not disclosed')).toBeVisible()
    for (const width of [390, 1280]) {
      await adminPage.setViewportSize({ width, height: 850 })
      expect(await listing.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await expect(adminPage.getByRole('button', { name: 'Approve and publish' })).toBeVisible()
    }
    const reason = 'Please confirm the shift hours.'
    await adminPage.getByLabel('Moderation reason or information needed').fill(reason)
    adminPage.once('dialog', (dialog) => dialog.accept())
    await adminPage.getByRole('button', { name: 'Request for more information' }).click()
    await expect(adminPage.getByText('changes requested', { exact: true })).toBeVisible()
    await poster.reload()
    await expect(poster.getByRole('heading', { name: 'More information requested' })).toBeVisible()
    await expect(poster.getByText(reason, { exact: true })).toBeVisible()
    const response = 'The shift runs from 9 AM to 5 PM.'
    await poster.getByLabel('Response to the admin (optional)').fill(response)
    await poster.getByRole('button', { name: 'Resubmit for approval' }).click()
    await expect(poster.getByText('pending approval', { exact: true })).toBeVisible()
    await adminPage.reload()
    await expect(adminPage.getByText(response, { exact: true })).toBeVisible()
    adminPage.once('dialog', (dialog) => dialog.accept())
    await adminPage.getByRole('button', { name: 'Approve and publish' }).click()
    await expect(adminPage.getByText('published', { exact: true })).toBeVisible()
    for (const [action, status] of [
      ['Close', 'closed'],
      ['Archive', 'archived'],
      ['Unarchive', 'closed'],
    ]) {
      poster.once('dialog', (dialog) => dialog.accept())
      await poster.getByRole('button', { name: action, exact: true }).click({ timeout: 5000 })
      await expect(poster.getByText(status, { exact: true })).toBeVisible()
    }
    await poster.getByRole('button', { name: 'Submit reopening for approval' }).click()
    await expect(poster.getByText('pending approval', { exact: true })).toBeVisible()
    expect((await seeking.request.get('/api/v1/jobs/' + jobId)).status()).toBe(404)
    await adminPage.reload()
    adminPage.once('dialog', (dialog) => dialog.accept())
    await adminPage.getByRole('button', { name: 'Approve and publish' }).click()
    await expect(adminPage.getByText('published', { exact: true })).toBeVisible()
    const seeker = await seeking.newPage()
    await seeker.goto('/app/notifications')
    await expect(seeker).toHaveTitle('Jobs for Women')
    await expect(seeker).toHaveURL(origin + '/app')
    await expect(seeker.locator('.sidebar .brand-mark img')).toHaveJSProperty('naturalWidth', 2000)
    await expect(seeker.getByRole('banner').getByLabel(/^Notifications/)).toHaveCount(0)
    await seeker.goto('/app/testimonials')
    await expect(seeker).toHaveURL(origin + '/app')
    await seeker.goto('/app/get-started')
    await seeker.getByRole('link', { name: 'Skip for now' }).click()
    await expect(seeker.getByRole('heading', { name: 'Your job search' })).toBeVisible()
    for (const path of ['/app/find-jobs', '/app/recommended']) {
      await seeker.goto(path)
      await expect(seeker.getByRole('link', { name: input.title })).toBeVisible()
      const filters = seeker.locator('#job-filters')
      const results = seeker.locator('.market-results')
      await seeker.getByRole('button', { name: 'More filters' }).click()
      await expect(seeker.getByLabel('Work mode')).toBeVisible()
      expect(await filters.evaluate(el => el.getBoundingClientRect().bottom))
        .toBeLessThanOrEqual(await results.evaluate(el => el.getBoundingClientRect().top))
      await seeker.getByRole('button', { name: 'Clear all' }).click()
      await expect(seeker.locator('#job-options')).toBeHidden()
    }
    await seeker.goto('/app/find-jobs/' + jobId)
    await expect(seeker.getByRole('heading', { name: input.title })).toBeVisible()
    await expect(seeker.getByRole('link', { name: 'Apply now' })).toHaveCount(0)
    await seeker.goto('/app/find-jobs/' + jobId + '/apply')
    await expect(seeker.getByRole('heading', { name: 'Apply for a job' })).toBeVisible()
    expect((await seeking.request.post('/api/v1/jobs/' + jobId + '/apply', {
      headers: { Origin: origin },
      data: { revision: 0 },
    })).status()).toBe(403)

    await JobSeekerProfile.updateOne(
      { user: candidate.id },
      {
        status: 'APPROVED',
        sections: {
          personal: { city: 'Pune', headline: 'Operations specialist' },
          career: { careerStatus: 'Fresher' },
        },
      },
    )
    await seeker.goto('/app/find-jobs')
    await seeker.getByRole('link', { name: input.title }).click()
    await seeker.getByRole('button', { name: 'Save job', exact: true }).click()
    await expect(
      seeker.getByRole('button', { name: 'Remove saved job' }),
    ).toBeVisible()
    await seeker.getByRole('link', { name: 'Apply now' }).click()
    await seeker.getByRole('button', { name: '3 Resume' }).click()
    await seeker.getByLabel('Upload a resume').setInputFiles({
      name: 'resume.pdf',
      mimeType: 'application/pdf',
      buffer: await resumePdf(),
    })
    await expect(seeker.getByText('resume.pdf', { exact: true })).toBeVisible()
    await seeker.getByRole('button', { name: '5 Review and submit' }).click()
    await seeker.getByLabel(/consent to sharing/).check()
    await seeker.getByRole('button', { name: 'Submit application' }).click()
    await expect(
      seeker.getByRole('heading', { name: 'Application submitted' }),
    ).toBeVisible()
    await seeker.getByRole('link', { name: 'View application' }).click()
    await expect(
      seeker.getByRole('heading', { name: 'Application timeline' }),
    ).toBeVisible()
    await poster.goto('/app/applicants')
    const submittedFrom = poster.getByLabel('Submitted from')
    await submittedFrom.fill('2000-01-01')
    expect(await submittedFrom.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(true)
    await submittedFrom.fill('')
    const applicationLink = poster.getByRole('link', { name: 'View application' })
    const applicant = poster.getByRole('link', { name: 'Candidate Test', exact: true })
    await expect(applicationLink).toBeVisible()
    await expect(applicant).toHaveAttribute('href', (await applicationLink.getAttribute('href'))!)
    await applicant.click()
    await expect(poster.getByRole('heading', { name: 'Resume', exact: true })).toBeVisible()
    await expect(poster.getByRole('button', { name: 'resume.pdf', exact: true })).toBeVisible()
    const [resumeDownload] = await Promise.all([
      poster.waitForEvent('download'),
      poster.getByRole('button', { name: 'Download resume' }).click(),
    ])
    expect(resumeDownload.suggestedFilename()).toBe('resume.pdf')
    expect(await resumeDownload.failure()).toBeNull()
    await poster.getByLabel('Update status').selectOption('SHORTLISTED')
    await poster
      .getByRole('button', { name: 'Update status', exact: true })
      .click()
    await seeker.reload()
    await expect(
      seeker
        .getByRole('main')
        .getByText('Application shortlisted.', { exact: true }),
    ).toBeVisible()

    const applicationPath = new URL(poster.url()).pathname
    const navigation = poster.getByRole('navigation', { name: 'Workspace navigation' })
    await expect(navigation.getByRole('link', { name: 'Shortlisted candidates' })).toHaveCount(0)
    await expect(navigation.getByRole('link', { name: 'Interviews', exact: true })).toHaveCount(0)
    await navigation.getByRole('link', { name: 'Applicants' }).click()
    const view = poster.getByRole('combobox', { name: 'Applicant view' })
    await expect(view).toHaveValue('')
    await expect(view.getByRole('option')).toHaveText([
      'All applicants', 'Shortlisted', 'Upcoming interviews', 'Interviewed',
    ])
    await poster.setViewportSize({ width: 390, height: 844 })
    await view.selectOption({ label: 'Shortlisted' })
    await expect(poster).toHaveURL('/app/applicants?status=SHORTLISTED')
    await expect(poster.getByRole('heading', { name: 'Applicants' })).toBeVisible()
    await expect(applicant).toBeVisible()
    await view.selectOption({ label: 'Upcoming interviews' })
    await expect(poster).toHaveURL('/app/applicants?status=INTERVIEW_SCHEDULED&sort=interview')
    await expect(poster.getByRole('heading', { name: 'No upcoming interviews' })).toBeVisible()
    await view.selectOption({ label: 'All applicants' })
    await expect(poster).toHaveURL('/app/applicants')
    await expect(applicant).toBeVisible()
    await poster.setViewportSize({ width: 1366, height: 900 })
    await poster.goto(applicationPath)
    const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
    const interviewDate = poster.getByLabel('Interview date and time')
    await interviewDate.fill('2000-01-01T12:00')
    expect(await interviewDate.evaluate((input: HTMLInputElement) => input.validity.rangeUnderflow)).toBe(true)
    await interviewDate.fill(day + 'T09:45')
    await poster.getByRole('combobox', { name: 'Time zone' }).selectOption('Asia/Kolkata')
    await poster.getByLabel('Meeting URL').fill('https://example.com/meeting')
    const [scheduled] = await Promise.all([
      poster.waitForResponse((response) =>
        response.url().endsWith('/interviews') && response.request().method() === 'POST'),
      poster.getByRole('button', { name: 'Save interview' }).click(),
    ])
    expect(scheduled.status()).toBe(200)
    expect(scheduled.request().postDataJSON().at).toBe(day + 'T04:15:00.000Z')
    await poster.goto('/app/interviews')
    await expect(poster).toHaveURL('/app/applicants?status=INTERVIEW_SCHEDULED&sort=interview')
    await expect(view).toHaveValue('INTERVIEW_SCHEDULED')
    await applicant.click()
    await poster.getByLabel('Update status').selectOption('INTERVIEW_COMPLETED')
    await poster.getByRole('button', { name: 'Update status' }).click()
    await expect(poster.getByText('Status updated.', { exact: true })).toBeVisible()
    await poster.getByRole('link', { name: /Back to applications/ }).click()
    await expect(view).toHaveValue('INTERVIEW_SCHEDULED')
    await view.selectOption({ label: 'Interviewed' })
    await expect(poster).toHaveURL('/app/applicants?status=INTERVIEW_COMPLETED')
    await expect(applicant).toBeVisible()

    await RecruiterProfile.updateOne({ user: recruiter.id }, { status: 'DRAFT' })
    await poster.goto('/app/get-started')
    await poster.getByRole('link', { name: 'Skip for now' }).click()
    await expect(poster.getByRole('heading', { name: 'Hiring activity' })).toBeVisible()
    await poster.goto('/app/shortlisted')
    await expect(poster).toHaveURL('/app/applicants?status=SHORTLISTED')
    await expect(poster.getByRole('heading', { name: 'No shortlisted candidates yet' })).toBeVisible()
    await view.selectOption({ label: 'Upcoming interviews' })
    await expect(poster.getByRole('heading', { name: 'No upcoming interviews' })).toBeVisible()
    await poster.getByRole('link', { name: 'Manage jobs' }).click()
    await expect(poster.getByRole('heading', { name: 'Manage jobs' })).toBeVisible()
    await poster.getByRole('link', { name: 'Post a job' }).click()
    await expect(poster.getByRole('link', { name: 'Complete profile' })).toBeVisible()
    await expect(poster.getByLabel('Job title')).toHaveCount(0)
    expect((await hiring.request.post('/api/v1/recruiter/jobs', {
      headers: { Origin: origin },
      data: input,
    })).status()).toBe(403)
  } finally {
    await hiring.close()
    await seeking.close()
    await reviewing.close()
  }
})
test.beforeAll(async () => {
  await mongoose.connect(
    'mongodb://127.0.0.1:27017/' + process.env.JFW_BROWSER_DB,
  )
})
test.afterAll(async () => {
  await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})
test('mobile application tracker filters by status and archive from one dropdown', async ({ page }) => {
  const password = 'tracker-test-password'
  const candidate = await User.create({
    firstName: 'Tracker', lastName: 'Test', email: 'tracker@example.com',
    role: 'JOB_SEEKER', verifiedAt: new Date(), passwordHash: await bcrypt.hash(password, 4),
  })
  await JobSeekerProfile.create({ user: candidate.id })
  await JobApplication.create({
    candidate: candidate.id, job: new mongoose.Types.ObjectId(),
    organization: new mongoose.Types.ObjectId(), recruiter: new mongoose.Types.ObjectId(),
    reference: 'TRACKER-1', status: 'SUBMITTED', submittedAt: new Date(),
    input: {}, jobSnapshot: { title: 'Studio assistant', company: 'Studio' },
  })
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { Origin: origin },
    data: { email: candidate.email, role: candidate.role, password },
  })
  expect(login.status()).toBe(200)
  const path = '/app/find-jobs/applications'
  await page.goto(path + '?company=Studio&page=2')
  const status = page.getByRole('combobox', { name: /status/i })
  await expect(status).toHaveValue('')
  await status.selectOption({ label: 'Submitted' })
  await expect(page).toHaveURL(path + '?company=Studio&status=SUBMITTED')
  const job = page.getByRole('link', { name: 'Studio assistant' })
  await expect(job).toBeVisible()
  await status.selectOption({ label: 'Shortlisted' })
  await expect(page.getByRole('heading', { name: 'No applications here' })).toBeVisible()
  await status.selectOption({ label: 'Archived' })
  await expect(page).toHaveURL(path + '?company=Studio&archived=true')
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page).toHaveURL(/company=Studio&sort=recent/)
  await expect(status).toHaveValue('archived')
  await status.selectOption({ label: 'All applications' })
  await expect(page).toHaveURL(path + '?company=Studio&sort=recent')
  await expect(job).toBeVisible()
})

test('platform analytics renders interactive pie charts and filters historical periods', async ({ page }) => {
  const password = 'analytics-browser-password'
  const passwordHash = await bcrypt.hash(password, 4)
  const administrator = await User.create({
    firstName: 'Analytics', lastName: 'Admin', email: 'analytics-admin@example.com',
    role: 'ADMIN', passwordHash, verifiedAt: new Date(),
  })
  await User.create({
    firstName: 'Analytics', lastName: 'Seeker', email: 'analytics-seeker@example.com',
    role: 'JOB_SEEKER', passwordHash, verifiedAt: new Date(),
  })
  await User.create({
    firstName: 'Analytics', lastName: 'Poster', email: 'analytics-poster@example.com',
    role: 'JOB_POSTER', passwordHash, verifiedAt: new Date(),
  })
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { Origin: origin },
    data: { email: administrator.email, role: administrator.role, password },
  })
  expect(login.status()).toBe(200)
  await page.goto('/app/analytics')
  await expect(page.getByRole('heading', { name: 'Platform analytics' })).toBeVisible()
  await expect(page.locator('.analytics-pie')).toHaveCount(11)
  const roleChart = page.getByRole('img', { name: /^Registrations by role, pie chart/ })
  await expect(roleChart).toHaveCSS('background-image', /conic-gradient/)
  const seekerSlice = page.getByRole('button', { name: /^Job seeker/ })
  await seekerSlice.click()
  await expect(seekerSlice).toHaveAttribute('aria-pressed', 'true')
  await expect(roleChart).toHaveCSS('background-image', /237, 222, 232/)
  await expect(page.locator('.analytics-grid')).toHaveCSS('grid-template-columns', /^[\d.]+px$/)
  await page.setViewportSize({ width: 1366, height: 900 })
  await expect(page.locator('.analytics-grid')).toHaveCSS('grid-template-columns', /px .*px/)
  await page.getByLabel('Reporting period').selectOption('custom')
  await page.getByLabel('Start date').fill('2000-01-01')
  await page.getByLabel('End date').fill('2000-01-07')
  await page.getByRole('button', { name: 'Apply dates' }).click()
  await expect(page.getByText('No activity in this period.', { exact: true })).toHaveCount(11)
})
test('mobile signup navigation, email verification, onboarding drafts, and workspace drawer', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('img', { name: 'JFW — A platform built for women, by women' })).toHaveJSProperty('naturalWidth', 2000)
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/jfw-logo.png')
  await expect(
    page.getByRole('heading', { name: 'Your next opportunity starts here.' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Find your next job' }).click()
  await expect(
    page.getByRole('heading', { name: 'Create your candidate account' }),
  ).toBeVisible()
  await expect(page.getByLabel('Mobile number with country code')).toHaveValue(
    '+91',
  )
  const password = page.locator('input[name="password"]')
  const lengthError = page.getByText('Use at least 6 characters and at most 72 bytes.')
  await password.fill('abcde')
  await expect(lengthError).toBeVisible()
  await password.fill('abcdef')
  await expect(lengthError).toBeHidden()
  const response = await page.request.post('/api/v1/auth/register/job-seeker', {
    headers: { Origin: origin },
    data: {
      firstName: 'Browser',
      lastName: 'Candidate',
      email: address,
      phone: '+919876543210',
      password: 'abcdef',
      confirmPassword: 'abcdef',
      accept: true,
    },
  })
  expect(response.status()).toBe(201)
  const account = await User.findOne({ email: address }).orFail()
  const digest = createHmac('sha256', process.env.JFW_BROWSER_SECRET!)
    .update(
      JSON.stringify(['verify-email', account.id, account.email, '123456']),
    )
    .digest('hex')
  await EmailVerificationChallenge.updateOne(
    { _id: account._id },
    { $set: { digest } },
  ).orFail()
  await page.goto('/verify-email')
  await page.getByLabel('Verification code').fill('123456')
  await page.getByRole('button', { name: 'Verify email' }).click()
  await page.getByRole('link', { name: 'Skip for now' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Your profile is incomplete' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Complete profile' }).click()
  await expect(
    page.getByRole('heading', { name: 'Personal information' }),
  ).toBeVisible()
  const state = page.getByRole('combobox', { name: 'State' })
  const city = page.getByRole('combobox', { name: 'City' })
  await page.getByRole('button', { name: 'Save and continue' }).click()
  await expect(page.getByText('Please select your state.')).toBeVisible()
  await expect(page.getByText('Please add at least one skill.')).toBeVisible()
  await expect(state).toBeFocused()
  await state.selectOption('Karnataka')
  await expect(page.getByText('Please select your state.')).toHaveCount(0)
  await city.selectOption('Bengaluru')
  await state.selectOption('Maharashtra')
  await expect(city).toHaveValue('')
  await expect(city.locator('option', { hasText: 'Bengaluru' })).toHaveCount(0)
  await city.selectOption('Pune')
  await page.getByRole('combobox', { name: 'Qualification' }).selectOption('BTech')
  await page.getByRole('combobox', { name: 'Choose skills' }).selectOption('JavaScript')
  await page.getByRole('combobox', { name: 'Choose languages known' }).selectOption('Hindi')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Draft saved.')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Personal information' }).click()
  await expect(state).toHaveValue('Maharashtra')
  await expect(city).toHaveValue('Pune')
  await expect(page.getByRole('combobox', { name: 'Qualification' })).toHaveValue('BTech')
  await expect(page.getByRole('button', { name: 'Remove JavaScript' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Hindi' })).toBeVisible()
  await city.selectOption({ label: 'Enter another value' })
  await page.getByRole('textbox', { name: 'City (custom)' }).fill('Baramati')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Draft saved.')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Personal information' }).click()
  await expect(page.getByRole('textbox', { name: 'City (custom)' })).toHaveValue('Baramati')
  await page.getByRole('button', { name: /Save and continue/ }).click()
  await page.getByLabel('Upload resume', { exact: true }).setInputFiles({
    name: 'candidate_full_stack_engineer_resume.pdf',
    mimeType: 'application/pdf',
    buffer: await resumePdf(),
  })
  await expect(page.getByText('candidate_full_stack_engineer_resume.pdf')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Preview' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Download resume' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove file' })).toBeVisible()
  await page.getByRole('button', { name: 'Save and continue' }).click()
  await expect(page.getByRole('heading', { name: 'Review and submit' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Preview' })).toHaveCount(0)
  await expect(page.getByText('No details saved.')).toHaveCount(0)
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Edit Personal information' }).click()
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Share your experience' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.getByRole('link', { name: 'My profile' }).click()
  await page.getByRole('button', { name: 'Personal information' }).click()
  await expect(
    page.getByRole('heading', { name: 'Personal information' }),
  ).toBeVisible()
})
