import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePortalList } from '../../lib/ui/use-portal-list.ts'
import styles from './Select.module.css'

export type SelectOption = { value: string; label: string }

/**
 * The console's select (ui-rework.md §11.3): a console-drawn listbox, not a native
 * `<select>`. The platform popup is drawn by the OS and ignores the page's colours, so the whole
 * control is the page's: a button that opens a list the page styles. The button carries the
 * field's name, the list carries the options, and the parent owns the value and hears every pick.
 *
 * Table cells and compact rows name the control with `ariaLabel` instead of a visible `label`;
 * long lists (`searchable`) get a filter input above the open list, and optional fields report
 * the empty value through `clearable` and `placeholder`.
 */
export function Select({
  label,
  ariaLabel,
  value,
  onChange,
  options,
  width,
  placeholder,
  clearable = false,
  searchable = false,
  disabled = false,
}: {
  /** The visible field name. Omit it and name the control with `ariaLabel` instead. */
  label?: string
  /** The accessible name when no visible label is drawn. */
  ariaLabel?: string
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  /** The control's width in pixels; unset lets the parent's layout decide. */
  width?: number
  /** Stands in while no option matches the value. */
  placeholder?: string
  /** A × control that reports the empty value while a value is set. */
  clearable?: boolean
  /** A filter input above the open list. */
  searchable?: boolean
  /** Refuses opening the list and dims the control. */
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [query, setQuery] = useState('')
  const fieldRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listStyle = usePortalList(open, fieldRef)
  const id = useId()
  const labelId = `${id}-label`
  const listId = `${id}-list`
  const name = label ?? ariaLabel ?? ''

  const selected = options.find((option) => option.value === value)
  const visible =
    searchable && query !== ''
      ? options.filter((option) => option.label.toLowerCase().includes(query.toLowerCase()))
      : options

  const openList = () => {
    // the keyboard starts where the value is, not at the top of the list
    const index = options.findIndex((option) => option.value === value)
    setActive(Math.max(0, index))
    setQuery('')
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
      const target = event.target as Node
      if (!fieldRef.current?.contains(target) && !listRef.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // the open list's keyboard lives on the list itself, or on the filter input when there is one
  useEffect(() => {
    if (!open) return
    if (searchable) searchRef.current?.focus()
    else listRef.current?.focus()
  }, [open, searchable])

  const pick = (option: SelectOption) => {
    onChange(option.value)
    close(true)
  }

  // the keys the list and the filter input share; space belongs to the list, the input types it
  const move = (event: React.KeyboardEvent) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        setActive((current) => Math.min(visible.length - 1, current + 1))
        return true
      case 'ArrowUp':
        event.preventDefault()
        setActive((current) => Math.max(0, current - 1))
        return true
      case 'Home':
        event.preventDefault()
        setActive(0)
        return true
      case 'End':
        event.preventDefault()
        setActive(visible.length - 1)
        return true
      case 'Enter':
        event.preventDefault()
        if (visible[active]) pick(visible[active])
        return true
      case 'Escape':
        event.preventDefault()
        close(true)
        return true
      case 'Tab':
        close(false)
        return true
      default:
        return false
    }
  }

  const onListKeyDown = (event: React.KeyboardEvent) => {
    if (move(event)) return
    if (event.key === ' ') {
      event.preventDefault()
      if (visible[active]) pick(visible[active])
    }
  }

  const nameProps =
    label === undefined ? { 'aria-label': ariaLabel } : { 'aria-labelledby': labelId }

  return (
    <div
      ref={fieldRef}
      className={styles.field}
      style={width === undefined ? undefined : { width }}
    >
      {label === undefined ? null : (
        <span className={styles.label} id={labelId}>
          {label}
        </span>
      )}
      <div className={styles.controlRow}>
        <button
          ref={buttonRef}
          type="button"
          className={styles.control}
          aria-haspopup="listbox"
          aria-expanded={open}
          disabled={disabled}
          {...nameProps}
          onClick={() => (open ? close(true) : openList())}
        >
          <span className={styles.value}>{selected?.label ?? placeholder ?? ''}</span>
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
        {clearable && value !== '' && !disabled ? (
          <button
            type="button"
            className={styles.clear}
            aria-label={`Clear ${name}`}
            onClick={() => onChange('')}
          >
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
              <path
                d="M1 1l6 6M7 1L1 7"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        ) : null}
      </div>
      {open && searchable ? (
        <input
          ref={searchRef}
          className={styles.search}
          type="text"
          aria-label={`Search ${name}`}
          aria-controls={listId}
          aria-activedescendant={visible[active] ? `${id}-option-${active}` : undefined}
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value)
            setActive(0)
          }}
          onKeyDown={move}
        />
      ) : null}
      {open && listStyle
        ? createPortal(
            visible.length === 0 ? (
              <div className={styles.list} style={listStyle}>
                <div className={styles.empty}>No matches</div>
              </div>
            ) : (
              <ul
                id={listId}
                ref={listRef}
                className={styles.list}
                style={listStyle}
                // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA listbox pattern puts the listbox role on the popup container; the list is keyboard-driven through its own keydown
                role="listbox"
                {...nameProps}
                aria-activedescendant={searchable ? undefined : `${id}-option-${active}`}
                tabIndex={-1}
                onKeyDown={onListKeyDown}
              >
                {visible.map((option, index) => (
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
            ),
            document.body,
          )
        : null}
    </div>
  )
}
