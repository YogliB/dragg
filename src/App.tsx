import { useEffect, useState } from 'react'
import { getDb, getRawDb } from './db/adapter'
import { stages as stagesTable, tasks as tasksTable } from './db/schema'
import { asc } from 'drizzle-orm'
import { useDraggStore } from './store'
import { KanbanBoard } from './components/KanbanBoard'
import { XtermPane } from './components/XtermPane'
import './App.css'

function App() {
  const { setStages, setTasks, selectedTaskId, activeRunByTask, agentBinary,
    setAgentConfig, setSelectedTask } = useDraggStore()
  const [loading, setLoading] = useState(true)
  const [agentInput, setAgentInput] = useState(agentBinary)
  const [, setOrphanCleaned] = useState(false)

  useEffect(() => {
    const init = async () => {
      // Orphan cleanup: mark any 'running'/'queued' runs as failed on startup
      // (process died between sessions)
      const timeoutId = setTimeout(() => setOrphanCleaned(true), 2000)
      try {
        const rawDb = await getRawDb()
        await rawDb.execute(
          `UPDATE runs SET status = 'failed', failed_reason = 'orphaned: app restarted', ended_at = datetime('now') WHERE status IN ('running', 'queued')`,
        )
        const db = await getDb()
        const [stageRows, taskRows] = await Promise.all([
          db.select().from(stagesTable).orderBy(asc(stagesTable.position)),
          db.select().from(tasksTable).orderBy(asc(tasksTable.position)),
        ])
        setStages(stageRows)
        setTasks(taskRows)
      } finally {
        clearTimeout(timeoutId)
        setOrphanCleaned(true)
        setLoading(false)
      }
    }

    init().catch(console.error)
  }, [])

  const selectedTask = useDraggStore((s) => s.tasks.find((t) => t.id === s.selectedTaskId))
  const activeRun = selectedTaskId ? activeRunByTask[selectedTaskId] : null

  const runIdForPane = activeRun?.id ?? null

  if (loading) {
    return <div className="loading">Loading Dragg…</div>
  }

  return (
    <div className="app-layout">
      <header className="app-header">
        <span className="app-logo">Dragg</span>
        <div className="agent-config">
          <input
            type="text"
            value={agentInput}
            onChange={(e) => setAgentInput(e.target.value)}
            onBlur={() => setAgentConfig(agentInput.trim() || 'claude', [])}
            placeholder="Agent binary (e.g. claude)"
            className="agent-input"
            title="Agent CLI binary name"
          />
        </div>
      </header>

      <div className="app-body">
        <div className="board-pane">
          <KanbanBoard />
        </div>

        {selectedTaskId && (
          <div className="stream-pane">
            <div className="stream-pane-header">
              <span className="task-title-label">{selectedTask?.title ?? 'Task'}</span>
              <button
                className="close-stream"
                onClick={() => setSelectedTask(null)}
                title="Close stream pane"
              >
                ✕
              </button>
            </div>
            <XtermPane runId={runIdForPane} />
          </div>
        )}
      </div>
    </div>
  )
}

export default App
