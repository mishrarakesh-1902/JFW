import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import { email, password } from './auth.js'
import { User } from './models.js'
const address = email.parse(process.env.ADMIN_EMAIL)
const pass = password.parse(process.env.ADMIN_PASSWORD)
if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI.')
await mongoose.connect(process.env.MONGODB_URI)
try {
  await User.init()
  const existing = await User.findOne({ email: address })
  if (existing && existing.role !== 'ADMIN')
    throw new Error('This email is already in use.')
  if (!existing)
    await User.create({
      email: address,
      firstName: 'Platform',
      lastName: 'Administrator',
      role: 'ADMIN',
      verifiedAt: new Date(),
      passwordHash: await bcrypt.hash(pass, 12),
    })
  process.stdout.write(
    existing ? 'Administrator already exists.\n' : 'Administrator created.\n',
  )
} finally {
  await mongoose.disconnect()
}
