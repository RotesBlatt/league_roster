import { afterEach, describe, expect, test } from 'bun:test'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * The pre-commit hook runs from GUI commit tools whose PATH does not include ~/.bun/bin.
 * It must still find Bun there, and must fail loudly rather than skip silently when Bun is absent.
 */
const HOOK = join(import.meta.dir, '../../../../.githooks/pre-commit')
const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pre-commit-hook-'))
  tempDirs.push(dir)
  return dir
}

function stagedRepo(): string {
  const repo = tempDir()
  Bun.spawnSync(['git', 'init', '-q'], { cwd: repo })
  writeFileSync(join(repo, 'staged.txt'), 'content')
  Bun.spawnSync(['git', 'add', 'staged.txt'], { cwd: repo })
  return repo
}

describe('pre-commit hook', () => {
  test('finds Bun in ~/.bun/bin when PATH does not contain it', () => {
    const repo = stagedRepo()
    const home = tempDir()
    const binDir = join(home, '.bun/bin')
    mkdirSync(binDir, { recursive: true })
    const argsFile = join(home, 'bun-args')
    const bun = join(binDir, 'bun')
    writeFileSync(bun, `#!/bin/sh\nprintf '%s\\n' "$*" > "${argsFile}"\n`)
    chmodSync(bun, 0o755)

    const result = Bun.spawnSync(['/bin/sh', HOOK], {
      cwd: repo,
      env: { HOME: home, PATH: '/usr/bin:/bin' },
    })

    expect(result.exitCode).toBe(0)
    expect(readFileSync(argsFile, 'utf8').trim()).toBe(
      'x biome check --staged --write --no-errors-on-unmatched',
    )
  })

  test('fails with a clear message when Bun cannot be found', () => {
    const repo = stagedRepo()
    const home = tempDir()

    const result = Bun.spawnSync(['/bin/sh', HOOK], {
      cwd: repo,
      env: { HOME: home, PATH: '/usr/bin:/bin' },
    })

    expect(result.exitCode).toBe(1)
    expect(result.stderr.toString()).toContain('bun not found')
  })
})
