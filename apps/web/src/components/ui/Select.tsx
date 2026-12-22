import { useEffect, useId, useRef, useState } from 'react'
import styles from './Select.module.css'

export type SelectOption = { value: string; label: string }

/**
 * The console's select (ui-rework.md §11.3 slice 8): a console-drawn listbox, not a native
 * `<select>`. The platform popup is drawn by the OS and ignores the page's colours, so the whole
 * control is the page's: a button that opens a list the page styles. The button carries the
 * field's name, the list carries the options, and the parent owns the value and hears every pick.
 */
export function Select({
  label,
  value,
  onChange,
  options,
  width,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  /** The control's width in pixels; unset lets the parent's layout decide. */
  width?: number
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const fieldRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const id = useId()
  const labelId = `${id}-label`

  const selected = options.find((option) => option.value === value)

  const openList = () => {
    // the keyboard starts where the value is, not at the top of the list
    const index = options.findIndex((option) => option.value === value)
    setActive(Math.max(0, index))
    setOpen(true)
  }

  const close = (focusButton: boolean) => {
    setOpen(false)
    if (focusButton) buttonRef.current?.focus()
  }

  // a click anywhere outside the field closes the list
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!fieldRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // the list takes focus while it is open, so the arrow keys have somewhere to live
  useEffect(() => {
    if (open) listRef.current?.focus()
  }, [open])

  const pick = (option: SelectOption) => {
    onChange(option.value)
    close(true)
  }

  const onListKeyDown = (event: React.KeyboardEvent) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        setActive((current) => Math.min(options.length - 1, current + 1))
        break
      case 'ArrowUp':
        event.preventDefault()
        setActive((current) => Math.max(0, current - 1))
        break
      case 'Home':
        event.preventDefault()
        setActive(0)
        break
      case 'End':
        event.preventDefault()
        setActive(options.length - 1)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        if (options[active]) pick(options[active])
        break
      case 'Escape':
        event.preventDefault()
        close(true)
        break
      case 'Tab':
        close(false)
        break
    }
  }

  return (
    <div
      ref={fieldRef}
      className={styles.field}
      style={width === undefined ? undefined : { width }}
    >
      <span className={styles.label} id={labelId}>
        {label}
      </span>
      <button
        ref={buttonRef}
        type="button"
        className={styles.control}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={labelId}
        onClick={() => (open ? close(true) : openList())}
      >
        <span className={styles.value}>{selected?.label ?? ''}</span>
        <svg
          className={styles.chevron}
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
      {open && (
        <ul
          ref={listRef}
          className={styles.list}
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA listbox pattern puts the listbox role on the popup container; the list is keyboard-driven through its own keydown
          role="listbox"
          aria-labelledby={labelId}
          aria-activedescendant={`${id}-option-${active}`}
          tabIndex={-1}
          onKeyDown={onListKeyDown}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-option-${index}`}
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA listbox pattern puts the option role on each item; the active option carries the tab stop and the list owns the arrow keys
              role="option"
              aria-selected={option.value === value}
              data-active={String(index === active)}
              data-value={option.value}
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
      )}
    </div>
  )
}
