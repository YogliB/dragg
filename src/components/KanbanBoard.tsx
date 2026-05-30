import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd'
import { useDraggStore } from '../store'
import { getDb } from '../db/adapter'
import { tasks as tasksTable } from '../db/schema'
import { eq } from 'drizzle-orm'
import { startAgentRun } from '../services/agentRunner'
import { useState } from 'react'

const newId = () => crypto.randomUUID()

export function KanbanBoard() {
  const { stages, tasks, activeRunByTask, selectedTaskId, agentBinary, agentArgs,
    setTasks, setSelectedTask, moveTask, rollbackTask, setActiveRun } = useDraggStore()

  const [newTaskTitle, setNewTaskTitle] = useState('')

  const onDragEnd = async (result: DropResult) => {
    const { draggableId, destination, source } = result
    if (!destination) return
    if (destination.droppableId === source.droppableId && destination.index === source.index) return

    const task = tasks.find((t) => t.id === draggableId)
    if (!task) return

    const prevStageId = task.stageId
    const prevPosition = task.position
    const newStageId = destination.droppableId

    // Compute new position between neighbors
    const stageTasks = tasks
      .filter((t) => t.stageId === newStageId && t.id !== draggableId)
      .sort((a, b) => a.position - b.position)

    const before = stageTasks[destination.index - 1]?.position ?? 0
    const after = stageTasks[destination.index]?.position ?? (before + 2)
    const newPosition = (before + after) / 2

    // Optimistic update
    moveTask(draggableId, newStageId, newPosition)

    try {
      const db = await getDb()
      await db
        .update(tasksTable)
        .set({ stageId: newStageId, position: newPosition, updatedAt: new Date().toISOString() })
        .where(eq(tasksTable.id, draggableId))

      // Auto-trigger run when moving to any non-todo stage
      if (newStageId !== 'todo' && newStageId !== source.droppableId) {
        const stage = stages.find((s) => s.id === newStageId)
        if (!stage) return

        // Per-project concurrent run guard: check active runs
        const activeRuns = Object.keys(activeRunByTask)
        if (activeRuns.length > 0) {
          console.log('[dragg] concurrent run guard: run already active, skipping auto-trigger')
          return
        }

        const runId = newId()
        const prompt = `${stage.systemPrompt}\n\n${task.title}${task.description ? '\n\n' + task.description : ''}`

        const runRow = {
          id: runId,
          taskId: draggableId,
          agentBinary,
          agentArgs: JSON.stringify(agentArgs),
          cwd: '',
          status: 'queued' as const,
          startedAt: new Date().toISOString(),
        }

        setActiveRun(draggableId, { ...runRow, failedReason: null, pid: null, gitStashRef: null, endedAt: null })

        await startAgentRun({
          runId,
          taskId: draggableId,
          agent: { binary: agentBinary, baseArgs: agentArgs },
          prompt,
          cwd: '',
          onChunk: () => {},
          onTerminate: (status) => {
            setActiveRun(draggableId, null)
            if (status === 'failed') {
              console.warn(`[dragg] run ${runId} failed`)
            }
          },
        }).catch((e) => {
          // Rollback on start failure
          rollbackTask(draggableId, prevStageId, prevPosition)
          setActiveRun(draggableId, null)
          console.error('[dragg] auto-trigger failed, rolling back:', e)
        })
      }
    } catch (e) {
      rollbackTask(draggableId, prevStageId, prevPosition)
      console.error('[dragg] drag commit failed:', e)
    }
  }

  const createTask = async () => {
    const title = newTaskTitle.trim()
    if (!title) return
    setNewTaskTitle('')

    const id = newId()
    const db = await getDb()
    const todoTasks = tasks.filter((t) => t.stageId === 'todo')
    const maxPos = todoTasks.reduce((m, t) => Math.max(m, t.position), 0)

    const newTask = {
      id,
      title,
      description: '',
      stageId: 'todo',
      position: maxPos + 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    await db.insert(tasksTable).values(newTask)
    setTasks([...tasks, newTask])
  }

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="kanban-board">
        {stages.sort((a, b) => a.position - b.position).map((stage) => {
          const stageTasks = tasks
            .filter((t) => t.stageId === stage.id)
            .sort((a, b) => a.position - b.position)

          return (
            <div key={stage.id} className="kanban-column">
              <div className="kanban-column-header">
                <span className="column-name">{stage.name}</span>
                <span className="column-count">{stageTasks.length}</span>
              </div>

              <Droppable droppableId={stage.id}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`kanban-column-body ${snapshot.isDraggingOver ? 'drag-over' : ''}`}
                  >
                    {stageTasks.map((task, index) => (
                      <Draggable key={task.id} draggableId={task.id} index={index}>
                        {(provided, snapshot) => (
                          <div
                            ref={provided.innerRef}
                            {...provided.draggableProps}
                            {...provided.dragHandleProps}
                            className={`kanban-card ${snapshot.isDragging ? 'dragging' : ''} ${selectedTaskId === task.id ? 'selected' : ''}`}
                            onClick={() => setSelectedTask(task.id === selectedTaskId ? null : task.id)}
                          >
                            <div className="card-title">{task.title}</div>
                            {activeRunByTask[task.id] && (
                              <div className="card-run-indicator" title="Agent running" />
                            )}
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}

                    {stage.id === 'todo' && (
                      <div className="task-create">
                        <input
                          type="text"
                          placeholder="Add task…"
                          value={newTaskTitle}
                          onChange={(e) => setNewTaskTitle(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && createTask()}
                          className="task-create-input"
                        />
                      </div>
                    )}
                  </div>
                )}
              </Droppable>
            </div>
          )
        })}
      </div>
    </DragDropContext>
  )
}
