import { mkdir, unlink, writeFile, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import multer from 'multer'
import type { Response } from 'express'
import { fail, production, token } from './core.js'
import { UploadedAsset } from './models.js'
const privatePath = resolve(process.env.LOCAL_UPLOAD_DIR ?? '.private')
export const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 },
}).single('file')
export function detect(buffer: Buffer, kind: string) {
  if (['resume', 'application-resume', 'submitted-resume'].includes(kind) &&
      buffer.subarray(0, 5).toString() === '%PDF-') return 'application/pdf'
  return undefined
}

export async function checkStorage() {
  if (!production) return
  if (!process.env.LOCAL_UPLOAD_DIR?.startsWith('/') ||
      !(await readFile('/proc/self/mountinfo', 'utf8')).split('\n')
        .some(line => line.split(' ')[4] === privatePath))
    throw new Error('Mount a private resume directory at LOCAL_UPLOAD_DIR.')
  const probe = resolve(privatePath, token())
  await writeFile(probe, '', { flag: 'wx', mode: 0o600 })
  await unlink(probe)
}

async function validPdf(bytes: Buffer) {
  if (!bytes.subarray(-1024).includes('%%EOF')) return false
  try {
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false })
    return pdf.getPages().length > 0
  } catch {
    return false
  }
}

export async function upload(
  file: Express.Multer.File | undefined,
  owner: string,
  kind: string,
) {
  if (!file) return fail(400, 'Select a file to upload.')
  const max = 5
  if (file.size > max * 1024 * 1024)
    return fail(413, 'File exceeds ' + max + ' MB.')
  const mime = detect(file.buffer, kind)
  if (!mime || mime !== file.mimetype || !/\.pdf$/i.test(file.originalname))
    return fail(415, 'The file type or signature is unsupported.')
  if (!(await validPdf(file.buffer)))
    return fail(415, 'Upload a readable, unencrypted PDF with at least one page.')
  const key = token()
  const provider = 'local'
  if (!production) await mkdir(privatePath, { recursive: true, mode: 0o700 })
  const path = resolve(privatePath, key)
  try {
    await writeFile(path, file.buffer, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC')
      await unlink(path).catch(() => undefined)
    return fail(503, 'Resume storage is unavailable.')
  }
  const object = {
    owner,
    kind,
    key,
    provider,
    name:
      file.originalname.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 180) ||
      'Document',
    mime,
    size: file.size,
  }
  try {
    return await UploadedAsset.create(object)
  } catch (error) {
    await removeObject(object)
    throw error
  }
}
type Asset = InstanceType<typeof UploadedAsset>
type Stored = { provider?: string | null; key?: string | null }
function localPath(asset: Stored) {
  if (asset.provider !== 'local' || !asset.key || !/^[a-f0-9]{64}$/.test(asset.key))
    return fail(404, 'File not found.')
  return resolve(privatePath, asset.key)
}
async function removeObject(asset: Stored) {
  await unlink(localPath(asset)).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
}
export async function removeAsset(asset: Asset) {
  await removeObject(asset)
  await asset.deleteOne()
}
export const assetInfo = (asset: Asset) => ({
  id: asset.id,
  name: asset.name,
  size: asset.size,
  mime: asset.mime,
  kind: asset.kind,
})
export async function download(res: Response, asset: Asset) {
  const bytes = await readAsset(asset)
  res.attachment(asset.name ?? 'Document')
  res.set({
    'Content-Type': asset.mime ?? 'application/octet-stream',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  return res.send(bytes)
}
export async function readAsset(asset: Asset) {
  return readFile(localPath(asset))
}
