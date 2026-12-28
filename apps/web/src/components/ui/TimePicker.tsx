import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { parseTime, timeOptions } from '../../lib/ui/time.ts'
import styles from './TimePicker.module.css'

const OPTIONS = timeOptions()

export type TimePickerProps = {
  /** The visible field name, drawn like the console `Select`'s label. */
  label?: string
  /** The stored `HH:MM`, or null while empty. */
  value: string | null
  /** Fires only with a valid `HH:MM` (or null when cleared) — bad typed text never reaches the form. */
  onChange: (value: string | null) => void
  /** Whether the typed text is currently unparseable — the form surfaces its inline error. */
  onInvalidChange?: (invalid: boolean) => void
  /** Refuses editing and dims the control. */
  disabled?: boolean
}

/**
 * The console's time control (matchday-form-ux.md §2): a 24h list in fixed 15-minute steps
 * drawn in the brand colour, plus a typed `HH:MM` override. The control emits only valid
 * values — bad typed text stays visible in the field and is reported through
 * `onInvalidChange`, while the value stays at the last valid time, so nothing invalid can
 * be submitted.
 */
export function TimePicker({
  label,
  value,
  onChange,
  onInvalidChange,
  disabled = false,
}: TimePickerProps) {
  const [text, setText] = useState(value ?? '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const fieldRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // what the control last reported: an external change to the value (a form reset) moves the
  // field, our own emissions do not
  const emitted = useRef<string | null>(value)
  const invalid = useRef(false)
  const id = useId()
  const labelId = `${id}-label`
  const name = label ?? 'Time'

  const current = parseTime(text) ?? value

  const onInvalidChangeRef = useRef(onInvalidChange)
  onInvalidChangeRef.current = onInvalidChange

  const report = useCallback((next: boolean) => {
    if (invalid.current === next) return
    invalid.current = next
    onInvalidChangeRef.current?.(next)
  }, [])

  const emit = (next: string | null) => {
    emitted.current = next
    onChange(next)
    report(false)
  }

  // an external change to the value moves the field; our own emissions do not
  useEffect(() => {
    if (value === emitted.current) return
    emitted.current = value
    setText(value ?? '')
    report(false)
  }, [value, report])

  // a click anywhere outside the field closes the list
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!fieldRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // the open list takes the keyboard
  useEffect(() => {
    if (open) listRef.current?.focus()
  }, [open])

  const openList = () => {
    // the keyboard starts where the value is, not at the top of the list
    const index = OPTIONS.findIndex((option) => option.value === current)
    setActive(Math.max(0, index))
    setOpen(true)
  }

  const close = () => {
    setOpen(false)
    inputRef.current?.focus()
  }

  const pick = (option: { value: string; label: string }) => {
    setText(option.value)
    emit(option.value)
    close()
  }

  const onTextChange = (raw: string) => {
    setText(raw)
    if (raw.trim() === '') {
      emit(null)
      return
    }
    const parsed = parseTime(raw)
    if (parsed === null) {
      report(true)
      return
    }
    emit(parsed)
  }

  const onListKeyDown = (event: React.KeyboardEvent) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        setActive((current) => Math.min(OPTIONS.length - 1, current + 1))
        return
      case 'ArrowUp':
        event.preventDefault()
        setActive((current) => Math.max(0, current - 1))
        return
      case 'Home':
        event.preventDefault()
        setActive(0)
        return
      case 'End':
        event.preventDefault()
        setActive(OPTIONS.length - 1)
        return
      case 'Enter':
      case ' ':
        event.preventDefault()
        if (OPTIONS[active]) pick(OPTIONS[active])
        return
      case 'Escape':
        event.preventDefault()
        close()
        return
      case 'Tab':
        setOpen(false)
        return
    }
  }

  return (
    <div ref={fieldRef} className={styles.field}>
      {label === undefined ? null : (
        <span className={styles.label} id={labelId}>
          {label}
        </span>
      )}
      <div className={styles.controlRow}>
        <input
          ref={inputRef}
          className={styles.input}
          type="text"
          inputMode="numeric"
          placeholder="HH:MM"
          value={text}
          disabled={disabled}
          aria-labelledby={label === undefined ? undefined : labelId}
          aria-label={label === undefined ? name : undefined}
          onChange={(event) => onTextChange(event.currentTarget.value)}
        />
        <button
          type="button"
          className={styles.chevron}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Open ${name} list`}
          disabled={disabled}
          onClick={() => (open ? close() : openList())}
        >
          <svg
            className={styles.chevronIcon}
            width="10"
            height="6"
            viewBox="0 0 10 6"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M1 1l4 4 4-4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      {open ? (
        <ul
          ref={listRef}
          className={styles.list}
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA listbox pattern puts the listbox role on the popup container; the list is keyboard-driven through its own keydown
          role="listbox"
          aria-label={name}
          tabIndex={-1}
          onKeyDown={onListKeyDown}
        >
          {OPTIONS.map((option, index) => (
            <li
              key={option.value}
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA listbox pattern puts the option role on each item; the active option carries the tab stop and the list owns the arrow keys
              role="option"
              aria-selected={option.value === current}
              data-active={String(index === active)}
              className={index === active ? styles.optionActive : styles.option}
              tabIndex={index === active ? 0 : -1}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  pick(option)
                }
              }}
              onClick={() => pick(option)}
              onMouseEnter={() => setActive(index)}
            >
              {option.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
