import { Image } from '@mantine/core'
import { useState } from 'react'

/**
 * A remote League glyph shown beside text (ui-rework.md §6.1). A missing asset is a placeholder,
 * never a throw: on a load error the image removes itself and the text stays the carrier.
 */
export function AssetIcon({ src, size = 16 }: { src: string; size?: number }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null

  return <Image src={src} alt="" w={size} h={size} fit="contain" onError={() => setFailed(true)} />
}
