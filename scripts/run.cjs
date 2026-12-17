const { spawn } = require('node:child_process')
const { existsSync } = require('node:fs')
if (existsSync('.env')) process.loadEnvFile('.env')
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const mode = process.argv[2]
// Explicit paths keep lazy-loaded dependencies from restarting the API on Windows and macOS.
const watchPaths = ['win32', 'darwin'].includes(process.platform) ? ['--watch-path=server', '--watch-path=shared'] : []
const apiArgs = mode === 'dev' ? ['--watch', ...watchPaths, 'server/index.mjs'] : ['server/index.mjs']
const children = [
  spawn(process.execPath, apiArgs, { stdio: 'inherit' }),
  spawn(process.execPath, [require.resolve('next/dist/bin/next'), mode, '--hostname', '127.0.0.1', ...process.argv.slice(3)], { stdio: 'inherit' }),
]
let stopping = false
function stop(code) {
  if (stopping) return
  stopping = true
  for (const child of children) child.kill()
  process.exitCode = code
}
for (const child of children) child.on('exit', code => stop(code ?? 1))
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
