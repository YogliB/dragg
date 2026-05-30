import { create } from 'zustand'
import { Stage, Task, Run } from '../db/schema'

interface DraggState {
  stages: Stage[]
  tasks: Task[]
  activeRunByTask: Record<string, Run>
  selectedTaskId: string | null
  agentBinary: string
  agentArgs: string[]

  setStages: (stages: Stage[]) => void
  setTasks: (tasks: Task[]) => void
  setActiveRun: (taskId: string, run: Run | null) => void
  setSelectedTask: (id: string | null) => void
  setAgentConfig: (binary: string, args: string[]) => void

  // Optimistic update for drag — store previous stage for rollback
  moveTask: (taskId: string, newStageId: string, newPosition: number) => void
  rollbackTask: (taskId: string, prevStageId: string, prevPosition: number) => void
}

export const useDraggStore = create<DraggState>((set) => ({
  stages: [],
  tasks: [],
  activeRunByTask: {},
  selectedTaskId: null,
  agentBinary: 'claude',
  agentArgs: [],

  setStages: (stages) => set({ stages }),
  setTasks: (tasks) => set({ tasks }),

  setActiveRun: (taskId, run) =>
    set((state) => {
      const next = { ...state.activeRunByTask }
      if (run) {
        next[taskId] = run
      } else {
        delete next[taskId]
      }
      return { activeRunByTask: next }
    }),

  setSelectedTask: (id) => set({ selectedTaskId: id }),

  setAgentConfig: (binary, args) => set({ agentBinary: binary, agentArgs: args }),

  moveTask: (taskId, newStageId, newPosition) =>
    set((state) => ({
      tasks: state.tasks.map((t) =>
        t.id === taskId ? { ...t, stageId: newStageId, position: newPosition } : t,
      ),
    })),

  rollbackTask: (taskId, prevStageId, prevPosition) =>
    set((state) => ({
      tasks: state.tasks.map((t) =>
        t.id === taskId ? { ...t, stageId: prevStageId, position: prevPosition } : t,
      ),
    })),
}))
