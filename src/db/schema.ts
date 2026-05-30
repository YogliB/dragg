import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'

export const stages = sqliteTable('stages', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  position: integer('position').notNull(),
  systemPrompt: text('system_prompt').notNull().default(''),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const tasks = sqliteTable('tasks', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  stageId: text('stage_id')
    .notNull()
    .references(() => stages.id, { onDelete: 'restrict' }),
  position: real('position').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const runs = sqliteTable('runs', {
  id: text('id').primaryKey(),
  taskId: text('task_id')
    .notNull()
    .references(() => tasks.id, { onDelete: 'cascade' }),
  agentBinary: text('agent_binary').notNull(),
  agentArgs: text('agent_args').notNull().default('[]'),
  cwd: text('cwd').notNull().default(''),
  status: text('status', {
    enum: ['queued', 'running', 'completed', 'failed', 'cancelled'],
  })
    .notNull()
    .default('queued'),
  failedReason: text('failed_reason'),
  pid: integer('pid'),
  gitStashRef: text('git_stash_ref'),
  startedAt: text('started_at').notNull().default(sql`(datetime('now'))`),
  endedAt: text('ended_at'),
})

export const runChunks = sqliteTable('run_chunks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  runId: text('run_id')
    .notNull()
    .references(() => runs.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  text: text('text').notNull(),
  ts: text('ts').notNull().default(sql`(datetime('now'))`),
})

export type Stage = typeof stages.$inferSelect
export type Task = typeof tasks.$inferSelect
export type Run = typeof runs.$inferSelect
export type RunChunk = typeof runChunks.$inferSelect
export type InsertStage = typeof stages.$inferInsert
export type InsertTask = typeof tasks.$inferInsert
export type InsertRun = typeof runs.$inferInsert
