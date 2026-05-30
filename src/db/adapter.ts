import Database from '@tauri-apps/plugin-sql'
import { drizzle } from 'drizzle-orm/sqlite-proxy'
import * as schema from './schema'

let _db: ReturnType<typeof drizzle> | null = null
let _sqliteDb: Database | null = null

export async function getRawDb(): Promise<Database> {
  if (_sqliteDb) return _sqliteDb
  await getDb()
  return _sqliteDb!
}

export async function getDb() {
  if (_db) return _db

  _sqliteDb = await Database.load('sqlite:dragg.db')

  // Enable WAL mode and foreign keys on every connection
  await _sqliteDb.execute('PRAGMA journal_mode = WAL')
  await _sqliteDb.execute('PRAGMA foreign_keys = ON')

  await runMigrations(_sqliteDb)

  _db = drizzle(
    async (sql, params, method) => {
      try {
        if (method === 'run') {
          await _sqliteDb!.execute(sql, params as unknown[])
          return { rows: [] }
        }
        const rows = await _sqliteDb!.select<Record<string, unknown>[]>(sql, params as unknown[])
        return { rows: rows.map(Object.values) }
      } catch (e: unknown) {
        console.error('DB error:', e)
        throw e
      }
    },
    { schema },
  )

  return _db
}

const CREATE_SQL = `
CREATE TABLE IF NOT EXISTS stages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  system_prompt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  stage_id TEXT NOT NULL REFERENCES stages(id) ON DELETE RESTRICT,
  position REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  agent_binary TEXT NOT NULL,
  agent_args TEXT NOT NULL DEFAULT '[]',
  cwd TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed','cancelled')),
  failed_reason TEXT,
  pid INTEGER,
  git_stash_ref TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS run_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  text TEXT NOT NULL,
  ts TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_run_chunks_run_id ON run_chunks(run_id, seq);
CREATE INDEX IF NOT EXISTS idx_tasks_stage_id ON tasks(stage_id, position);
CREATE INDEX IF NOT EXISTS idx_runs_task_id ON runs(task_id);
`

const DEFAULT_STAGES = [
  {
    id: 'todo',
    name: 'Todo',
    position: 0,
    system_prompt:
      'Review this task description. Clarify ambiguities, identify acceptance criteria, and flag any missing context before work begins.',
  },
  {
    id: 'in-progress',
    name: 'In Progress',
    position: 1,
    system_prompt:
      'Implement this task. State your plan, show which files you will touch, then execute. Report each file change.',
  },
  {
    id: 'review',
    name: 'Review',
    position: 2,
    system_prompt:
      'Review the work done for this task. Check for correctness, edge cases, and code quality. List findings with severity (critical/minor).',
  },
  {
    id: 'qa',
    name: 'QA',
    position: 3,
    system_prompt:
      'Test this task end-to-end. Describe your test cases, execute them, and report pass/fail. Flag any regressions.',
  },
  {
    id: 'done',
    name: 'Done',
    position: 4,
    system_prompt:
      'Summarize what was completed, any decisions made, and anything the next person should know.',
  },
]

async function runMigrations(db: Database) {
  for (const stmt of CREATE_SQL.split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.execute(stmt)
  }

  // Seed default stages if empty
  const rows = await db.select<{ count: number }[]>(
    'SELECT COUNT(*) as count FROM stages',
    [],
  )
  if (rows[0]?.count === 0) {
    for (const stage of DEFAULT_STAGES) {
      await db.execute(
        'INSERT INTO stages (id, name, position, system_prompt) VALUES (?, ?, ?, ?)',
        [stage.id, stage.name, stage.position, stage.system_prompt],
      )
    }
  }
}
