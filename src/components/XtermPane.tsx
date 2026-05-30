import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { listen } from '@tauri-apps/api/event'
import { getDb } from '../db/adapter'
import { runChunks } from '../db/schema'
import { eq, asc } from 'drizzle-orm'
import '@xterm/xterm/css/xterm.css'

const REPLAY_PAGE_SIZE = 500

interface Props {
  runId: string | null
}

type PaneState = 'empty' | 'starting' | 'streaming' | 'done'

export function XtermPane({ runId }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const [paneState, setPaneState] = useState<PaneState>('empty')

  useEffect(() => {
    if (!containerRef.current) return

    const term = new Terminal({
      theme: { background: '#0d1117', foreground: '#e6edf3' },
      fontFamily: '"JetBrains Mono", "Fira Code", monospace',
      fontSize: 13,
      cursorBlink: false,
      convertEol: true,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(containerRef.current)
    fit.fit()
    termRef.current = term
    fitRef.current = fit

    const observer = new ResizeObserver(() => fit.fit())
    observer.observe(containerRef.current)

    return () => {
      observer.disconnect()
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [])

  useEffect(() => {
    const term = termRef.current
    if (!term) return

    term.reset()

    if (!runId) {
      setPaneState('empty')
      return
    }

    setPaneState('starting')
    let unlisten: (() => void) | null = null
    let cancelled = false

    const setup = async () => {
      // Load historical chunks first (paginated via requestAnimationFrame)
      const db = await getDb()
      let page = 0
      let hasMore = true

      while (hasMore && !cancelled) {
        const chunks = await db
          .select()
          .from(runChunks)
          .where(eq(runChunks.runId, runId))
          .orderBy(asc(runChunks.seq))
          .limit(REPLAY_PAGE_SIZE)
          .offset(page * REPLAY_PAGE_SIZE)

        if (chunks.length > 0) {
          for (const chunk of chunks) {
            term.write(chunk.text)
          }
          setPaneState('streaming')
        }

        hasMore = chunks.length === REPLAY_PAGE_SIZE
        page++

        if (hasMore) {
          await new Promise<void>((r) => requestAnimationFrame(() => r()))
        }
      }

      if (cancelled) return

      // Subscribe to live chunks
      unlisten = await listen<string>(`run-chunk-${runId}`, (event) => {
        setPaneState('streaming')
        term.write(event.payload)
      })
    }

    setup().catch((e) => {
      console.error('[XtermPane] setup failed:', e)
      term.writeln(`\r\n\x1b[31m[Dragg] Failed to load run: ${e}\x1b[0m\r\n`)
    })

    return () => {
      cancelled = true
      unlisten?.()
    }
  }, [runId])

  if (paneState === 'empty') {
    return (
      <div className="xterm-pane xterm-pane--empty">
        <p>Select a task and start a run to see agent output here.</p>
      </div>
    )
  }

  if (paneState === 'starting') {
    return (
      <div className="xterm-pane xterm-pane--starting">
        <div ref={containerRef} className="xterm-container" />
        <div className="xterm-starting-overlay">Starting agent…</div>
      </div>
    )
  }

  return (
    <div className="xterm-pane xterm-pane--streaming">
      <div ref={containerRef} className="xterm-container" />
    </div>
  )
}
