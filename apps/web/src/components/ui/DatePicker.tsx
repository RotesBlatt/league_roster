import { MaskedDateInput } from '@mantine/dates'
import styles from './DatePicker.module.css'

export type DatePickerProps = {
  /** The visible field name, drawn like the console `Select`'s label. */
  label?: string
  /** The hint between the label and the input, like the console fields' descriptions. */
  description?: string
  /** The stored format, `YYYY-MM-DD`, or null while empty — the segments never leak their format. */
  value: string | null
  onChange: (value: string | null) => void
  /** Refuses editing and dims the control. */
  disabled?: boolean
}

/**
 * The console's date control (matchday-form-ux.md §2): Mantine's `MaskedDateInput` styled down —
 * segmented `DD-MM-YYYY` fields that accept typing, plus the calendar dropdown. The value crossing
 * the boundary is the stored `YYYY-MM-DD` (or null), so the form never sees a `Date` and the
 * segments never invent a format of their own.
 */
export function DatePicker({
  label,
  description,
  value,
  onChange,
  disabled = false,
}: DatePickerProps) {
  return (
    <div className={styles.field}>
      {label === undefined ? null : <span className={styles.label}>{label}</span>}
      {description === undefined ? null : <span className={styles.description}>{description}</span>}
      <MaskedDateInput
        className={styles.input}
        value={value}
        onChange={onChange}
        fieldsOrder={['day', 'month', 'year']}
        dateSeparator="-"
        disabled={disabled}
        dayInputLabel="Day"
        monthInputLabel="Month"
        yearInputLabel="Year"
      />
    </div>
  )
}
