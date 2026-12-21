import { PDFDocument } from 'pdf-lib'

export async function resumePdf() {
  const pdf = await PDFDocument.create()
  pdf.addPage()
  return Buffer.from(await pdf.save())
}
