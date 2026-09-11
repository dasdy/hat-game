import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

interface ShardDescriptor {
  index: number
  total: number
  port: number
  key: string
}

const DEFAULT_SHARDS = 4
const DEFAULT_PORT_BASE = 9876
const MAX_PORT = 65_535

function positiveInteger(
  name: string,
  value: string | undefined,
  fallback: number,
): number {
  const candidate = value ?? String(fallback)
  if (!/^[1-9]\d*$/.test(candidate)) {
    throw new Error(`${name} must be a positive integer`)
  }

  const parsed = Number(candidate)
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`${name} must be a safe positive integer`)
  }
  return parsed
}

function describeShards(): ShardDescriptor[] {
  const total = positiveInteger(
    'E2E_SHARDS',
    process.env.E2E_SHARDS,
    DEFAULT_SHARDS,
  )
  const portBase = positiveInteger(
    'E2E_PORT_BASE',
    process.env.E2E_PORT_BASE,
    DEFAULT_PORT_BASE,
  )
  const lastPort = portBase + total - 1
  if (portBase > MAX_PORT || lastPort > MAX_PORT) {
    throw new Error('E2E_PORT_BASE and E2E_SHARDS must select valid ports')
  }

  return Array.from({ length: total }, (_, offset) => {
    const index = offset + 1
    return {
      index,
      total,
      port: portBase + offset,
      key: `${String(index)}-of-${String(total)}`,
    }
  })
}

function buildOnce(repoRoot: string): void {
  if (
    process.env.CI !== undefined ||
    process.env.HAT_E2E_PREBUILT !== undefined
  ) {
    return
  }

  const build = spawnSync('make', ['build'], {
    cwd: repoRoot,
    stdio: 'inherit',
  })
  if (build.error) {
    throw build.error
  }
  if (build.status !== 0) {
    throw new Error(`make build failed with exit code ${String(build.status)}`)
  }
}

async function main(): Promise<void> {
  const webRoot = fileURLToPath(new URL('..', import.meta.url))
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
  const shards = describeShards()
  const additionalArgs = process.argv.slice(2)

  buildOnce(repoRoot)

  const playwrightCli = createRequire(import.meta.url).resolve(
    '@playwright/test/cli',
  )
  const children = new Set<ChildProcess>()
  let receivedSignal: NodeJS.Signals | undefined
  const forwardSignal = (signal: NodeJS.Signals): void => {
    receivedSignal = signal
    for (const child of children) {
      child.kill(signal)
    }
  }
  const handleSigint = (): void => {
    forwardSignal('SIGINT')
  }
  const handleSigterm = (): void => {
    forwardSignal('SIGTERM')
  }

  process.once('SIGINT', handleSigint)
  process.once('SIGTERM', handleSigterm)

  const results = await Promise.all(
    shards.map(
      (shard) =>
        new Promise<number>((resolve) => {
          const child = spawn(
            process.execPath,
            [
              playwrightCli,
              'test',
              '--grep',
              '@full',
              ...additionalArgs,
              `--shard=${String(shard.index)}/${String(shard.total)}`,
              '--workers=1',
            ],
            {
              cwd: webRoot,
              env: {
                ...process.env,
                HAT_E2E_SHARD: shard.key,
                HAT_E2E_PORT: String(shard.port),
                HAT_E2E_PREBUILT: '1',
              },
              stdio: 'inherit',
            },
          )
          children.add(child)

          let settled = false
          const settle = (exitCode: number): void => {
            if (settled) {
              return
            }
            settled = true
            children.delete(child)
            resolve(exitCode)
          }

          child.once('error', (error) => {
            console.error(`Shard ${shard.key} failed to start:`, error)
            settle(1)
          })
          child.once('exit', (code, signal) => {
            if (signal) {
              console.error(`Shard ${shard.key} exited on ${signal}`)
            }
            settle(code ?? 1)
          })
        }),
    ),
  )

  process.off('SIGINT', handleSigint)
  process.off('SIGTERM', handleSigterm)
  if (receivedSignal || results.some((exitCode) => exitCode !== 0)) {
    process.exitCode = 1
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
