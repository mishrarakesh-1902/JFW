import { HttpError, mail, smtpConfig } from './core.js'

try {
  const config = smtpConfig()
  if (!config) {
    throw new Error('Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and EMAIL_FROM_NAME in backend/.env.')
  }
  await mail(process.env.SMTP_TEST_TO || config.sender, 'Jobs for Women SMTP test', 'Your Jobs for Women backend sent this test email through SMTP.')
  console.log('SMTP accepted the test email. Check the test recipient inbox.')
} catch (error) {
  console.error(error instanceof HttpError || error instanceof Error ? error.message : 'SMTP test failed.')
  process.exitCode = 1
}
