import { z } from 'zod'
export const minPasswordLength = 6

export type Field = {
  key: string
  label: string
  kind?:
    | 'text'
    | 'number'
    | 'select'
    | 'tags'
    | 'textarea'
    | 'date'
    | 'month'
    | 'checkbox'
    | 'url'
    | 'email'
    | 'phone'
    | 'group'
  required?: boolean
  options?: string[]
  fields?: Field[]
}
export type Section = { id: string; title: string; fields: Field[] }
const f = (
  key: string,
  label: string,
  kind: Field['kind'] = 'text',
  required = false,
  options?: string[],
): Field => ({ key, label, kind, required, options })
const choice = (key: string, label: string, options: string, required = true) =>
  f(key, label, 'select', required, options.split('|'))
export const categories =
  'Information Technology|Software Development|Sales|Marketing|Human Resources|Finance and Accounting|Healthcare|Education|Customer Support|Operations|Administration|Design|Legal|Retail|Manufacturing|Data Science and Analytics|Banking|Other'.split(
    '|',
  )
export const designations =
  'Founder / Co-Founder|CEO|HR Manager|HR Executive|Talent Acquisition Specialist|Recruiter|Hiring Manager|Staffing Consultant|Other'.split(
    '|',
  )
export const industries =
  'IT and Software|Healthcare|Finance|Banking|Education|Manufacturing|E-commerce|Retail|Media|Consulting|Real Estate|Telecommunications|Logistics|Hospitality|Recruitment and Staffing|Government|Non-profit|Other'.split('|')
export const seeker: Section[] = [
  {
    id: 'personal',
    title: 'Personal information',
    fields: [
      f('name', 'Full name', 'text', true),
      f('phone', 'Mobile number', 'phone', true),
      f('state', 'State', 'text', true),
      f('city', 'City', 'text', true),
      f('skills', 'Skills', 'tags', true),
      f('qualification', 'Qualification', 'text', true),
      f('languages', 'Languages known', 'tags', true),
      f('workExperience', 'Work experience', 'textarea'),
    ],
  },
  { id: 'resume', title: 'Resume', fields: [] },
  { id: 'review', title: 'Review and submit', fields: [] },
]
export const poster: Section[] = [
  {
    id: 'recruiter',
    title: 'About you',
    fields: [
      f('name', 'Full name', 'text', true),
      f('designation', 'Designation', 'text', true, designations),
      choice('contact', 'Preferred contact method', 'Email|Phone|Either'),
    ],
  },
  {
    id: 'organization',
    title: 'About your company',
    fields: [
      f('displayName', 'Company name', 'text', true),
      f('website', 'Company website / LinkedIn profile', 'url', true),
      f('industry', 'Industry', 'select', true, industries),
    ],
  },
  { id: 'review', title: 'Review and submit', fields: [] },
]
export const sectionsFor = (role: string) =>
  role === 'JOB_SEEKER' ? seeker : poster

export type ProfileSections = Record<string, Record<string, unknown>>

// Read older saved profiles through the current fields without dropping their data.
export function currentProfileSections(
  role: string,
  sections: ProfileSections,
): ProfileSections {
  if (role !== 'JOB_SEEKER') return sections
  const personal = sections.personal ?? {}
  const oldSkills = sections.skills?.technical
  const education = sections.education?.entries
  return {
    ...sections,
    personal: {
      ...personal,
      name:
        personal.name ??
        ([personal.firstName, personal.lastName].filter(Boolean).join(' ') ||
          undefined),
      skills: personal.skills ?? oldSkills,
      qualification:
        personal.qualification ??
        (Array.isArray(education) ? education[0]?.qualification : undefined),
    },
  }
}
function schema(field: Field, complete: boolean): z.ZodType {
  const label = field.label
  let value: z.ZodType
  switch (field.kind) {
    case 'checkbox':
      value =
        complete && field.required
          ? z.literal(true, { error: label + ' must be confirmed.' })
          : z.boolean()
      break
    case 'number':
      value = z.number().min(0).max(1e12)
      break
    case 'tags':
      value = z
        .array(z.string().trim().min(1).max(120))
        .min(complete && field.required ? 1 : 0)
        .max(50)
      break
    case 'group':
      value = z
        .array(sectionSchema(field.fields ?? [], complete))
        .min(complete && field.required ? 1 : 0)
        .max(30)
      break
    case 'select':
      value = z.enum(field.options as [string, ...string[]])
      break
    case 'url':
      value = z.url({ protocol: /^https?$/ }).max(500)
      break
    case 'email':
      value = z.email().max(254)
      break
    case 'phone':
      value = z.string().regex(/^(?:\+91)?[6-9]\d{9}$/)
      break
    case 'date':
      value = z.iso.date()
      break
    case 'month':
      value = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      break
    default:
      value = z
        .string()
        .trim()
        .min(1)
        .max(field.kind === 'textarea' ? 3000 : 250)
  }
  return complete && field.required ? value : value.optional()
}
export function sectionSchema(fields: Field[], complete = false) {
  return z.strictObject(
    Object.fromEntries(
      fields.map((field) => [field.key, schema(field, complete)]),
    ),
  )
}
