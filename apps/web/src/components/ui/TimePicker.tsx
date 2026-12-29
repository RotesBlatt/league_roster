import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { parseTime, timeOptions } from '../../lib/ui/time.ts'
import { usePortalList } from '../../lib/ui/use-portal-list.ts'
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
 * drawn in the brand colour, plus a typed `HH:MM` override. Clicking the field opens the list —
 * like the date picker — and the field keeps the keyboard: typing overrides, arrows walk the
 * open list, Enter picks. The control emits only valid values — bad typed text stays visible
 * in the field and is reported through `onInvalidChange`, while the value stays at the last
 * valid time, so nothing invalid can be submitted.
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
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  // what the control last reported: an external change to the value (a form reset) moves the
  // field, our own emissions do not
  const emitted = useRef<string | null>(value)
  const invalid = useRef(false)
  const id = useId()
  const labelId = `${id}-label`
  const listId = `${id}-list`
  const name = label ?? 'Time'

  const listStyle = usePortalList(open, fieldRef)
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
      const target = event.target as Node
      if (!fieldRef.current?.contains(target) && !listRef.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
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
    // the highlight follows the typed time, so Enter keeps it instead of a stale option
    const index = OPTIONS.findIndex((option) => option.value === parsed)
    if (index >= 0) setActive(index)
  }

  // the field owns the keyboard while the list is open; ArrowDown also opens it from rest
  const onInputKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        openList()
      }
      return
    }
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
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && OPTIONS[active] ? `${id}-option-${active}` : undefined}
          aria-labelledby={label === undefined ? undefined : labelId}
          aria-label={label === undefined ? name : undefined}
          onClick={() => {
            if (!open) openList()
          }}
          onKeyDown={onInputKeyDown}
          onChange={(event) => onTextChange(event.currentTarget.value)}
        />
      </div>
      {open && listStyle
        ? createPortal(
            <ul
              id={listId}
              ref={listRef}
              className={styles.list}
              style={listStyle}
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA combobox pattern puts the listbox role on the popup; the field drives the keyboard through aria-activedescendant
              role="listbox"
              aria-label={name}
            >
              {OPTIONS.map((option, index) => (
                // biome-ignore lint/a11y/useFocusableInteractive: the field owns focus via aria-activedescendant; the options are not tab stops
                // biome-ignore lint/a11y/useKeyWithClickEvents: the field drives the keyboard; the options are click targets
                <li
                  key={option.value}
                  id={`${id}-option-${index}`}
                  // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA combobox pattern puts the option role on each item
                  role="option"
                  aria-selected={option.value === current}
                  data-active={String(index === active)}
                  className={index === active ? styles.optionActive : styles.option}
                  onClick={() => pick(option)}
                  onMouseEnter={() => setActive(index)}
                >
                  {option.label}
                </li>
              ))}
            </ul>,
            document.body,
          )
        : null}
    </div>
  )
}
