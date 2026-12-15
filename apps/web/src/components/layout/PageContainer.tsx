import { Box } from '@mantine/core'
import type { ReactNode } from 'react'
import { PAGE_WIDTHS, type PageWidth } from '../../lib/ui/page-container.ts'

/**
 * The one centred column every page and the header share (ui-rework.md §5). Width comes from the
 * size map and the horizontal gutter lives here too, so pages never pass their own `maw`/`px`.
 */
export function PageContainer({
  width = 'default',
  children,
}: {
  width?: PageWidth
  children: ReactNode
}) {
  return (
    <Box w="100%" mx="auto" px="md" style={{ maxWidth: PAGE_WIDTHS[width] }}>
      {children}
    </Box>
  )
}
