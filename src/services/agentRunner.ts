import { invoke } from '@tauri-apps/api/core'
import { listen, UnlistenFn } from '@tauri-apps/api/event'
import { getDb } from '../db/adapter'
import { runs, runChunks } from '../db/schema'
import { eq } from 'drizzle-orm'

export interface AgentConfig {
  binary: string
  baseArgs: string[]
}

export interface RunOptions {
  runId: string
  taskId: string
  agent: AgentConfig
  prompt: string
  cwd: string
  onChunk: (text: string) => void
  onTerminate: (status: 'completed' | 'failed', code?: number) => void
}

// Chunk batching: flush every 20 chunks or 100ms
const BATCH_SIZE = 20
const BATCH_MS = 100

export async function startAgentRun(opts: RunOptions): Promise<UnlistenFn> {
  const db = await getDb()

  // Insert run as queued first (before spawn)
  await db.insert(runs).values({
    id: opts.runId,
    taskId: opts.taskId,
    agentBinary: opts.agent.binary,
    agentArgs: JSON.stringify(opts.agent.baseArgs),
    cwd: opts.cwd,
    status: 'queued',
  })

  let seq = 0
  let batch: { runId: string; seq: number; text: string }[] = []
  let batchTimer: ReturnType<typeof setTimeout> | null = null

  const flushBatch = async () => {
    if (batch.length === 0) return
    const toFlush = batch
    batch = []
    if (batchTimer) {
      clearTimeout(batchTimer)
      batchTimer = null
    }
    try {
      // Single transaction for the batch
      const db_ = await getDb()
      for (const chunk of toFlush) {
        await db_.insert(runChunks).values(chunk)
      }
    } catch (e) {
      console.error(`[dragg] chunk flush failed for run ${opts.runId}:`, e)
    }
  }

  const scheduleBatch = () => {
    if (!batchTimer) {
      batchTimer = setTimeout(flushBatch, BATCH_MS)
    }
  }

  const unlistenChunk = await listen<string>(
    `run-chunk-${opts.runId}`,
    async (event) => {
      opts.onChunk(event.payload)
      batch.push({ runId: opts.runId, seq: seq++, text: event.payload })
      if (batch.length >= BATCH_SIZE) {
        await flushBatch()
      } else {
        scheduleBatch()
      }
    },
  )

  const unlistenTerminated = await listen<{
    run_id: string
    status: 'completed' | 'failed'
    code?: number
  }>(`run-terminated-${opts.runId}`, async (event) => {
    await flushBatch()
    const { status, code } = event.payload

    try {
      const db_ = await getDb()
      await db_
        .update(runs)
        .set({
          status,
          failedReason: status === 'failed' ? `exit code ${code ?? 'unknown'}` : null,
          endedAt: new Date().toISOString(),
        })
        .where(eq(runs.id, opts.runId))
    } catch (e) {
      console.error(`[dragg] run status update failed:`, e)
    }

    opts.onTerminate(status, code)
    unlistenChunk()
    unlistenTerminated()
  })

  // Spawn the process
  try {
    // Append prompt as final arg — never interpolated into a shell string
    const agentArgs = [...opts.agent.baseArgs, opts.prompt]

    const { pid } = await invoke<{ pid: number }>('start_run', {
      args: {
        run_id: opts.runId,
        task_id: opts.taskId,
        agent_binary: opts.agent.binary,
        agent_args: agentArgs,
        cwd: opts.cwd,
      },
    })

    await db
      .update(runs)
      .set({ status: 'running', pid })
      .where(eq(runs.id, opts.runId))
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    await db
      .update(runs)
      .set({ status: 'failed', failedReason: msg, endedAt: new Date().toISOString() })
      .where(eq(runs.id, opts.runId))

    unlistenChunk()
    unlistenTerminated()
    throw new Error(`Failed to start agent '${opts.agent.binary}': ${msg}`)
  }

  return () => {
    unlistenChunk()
    unlistenTerminated()
  }
}

export async function stopAgentRun(runId: string): Promise<void> {
  await invoke('stop_run', { runId })
  const db = await getDb()
  await db
    .update(runs)
    .set({ status: 'cancelled', endedAt: new Date().toISOString() })
    .where(eq(runs.id, runId))
}
