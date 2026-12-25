import { useId, useState } from 'react'

const customOption = '__custom__'

export function ChoiceInput({
  label,
  options,
  value = '',
  onChange,
  name,
  empty,
  required = false,
  maxLength = 150,
  customOptionLabel = 'Enter another value',
}: {
  label: string
  options: readonly string[]
  value?: string
  onChange?: (value: string) => void
  name?: string
  empty?: string
  required?: boolean
  maxLength?: number
  customOptionLabel?: string
}) {
  const id = useId()
  const [localValue, setLocalValue] = useState(value)
  const [enterCustom, setEnterCustom] = useState(false)
  const current = onChange ? value : localValue
  const custom = enterCustom || (!!current && !options.includes(current))
  const update = onChange ?? setLocalValue

  return (
    <div className="field choice-field">
      <label htmlFor={id}>
        {label}
        {required && <span className="required" aria-hidden="true"> *</span>}
      </label>
      <select
        id={id}
        name={custom ? undefined : name}
        value={custom ? customOption : current}
        required={required}
        onChange={(event) => {
          const next = event.target.value
          setEnterCustom(next === customOption)
          update(next === customOption ? '' : next)
        }}
      >
        <option value="">{empty ?? 'Select ' + label.toLowerCase()}</option>
        {options.map((option) => <option key={option}>{option}</option>)}
        <option value={customOption}>{customOptionLabel}</option>
      </select>
      {custom && (
        <input
          aria-label={label + ' (custom)'}
          name={name}
          value={current}
          required={required}
          maxLength={maxLength}
          onChange={(event) => update(event.target.value)}
        />
      )}
    </div>
  )
}
