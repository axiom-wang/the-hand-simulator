import type { Task, TaskId, TaskMeta } from './Task';
import { EggTask } from './egg';
import { ChopsticksTask } from './chopsticks';
import { PenTask } from './pen';
import { OrangeTask } from './orange';
import { GuitarTask } from './guitar';
import { FreeTask } from './free';

export interface TaskEntry {
  meta: TaskMeta;
  create: () => Task;
}

const make = <T extends Task>(C: new () => T): TaskEntry => {
  const probe = new C();
  return { meta: probe.meta, create: () => new C() };
};

export const TASKS: TaskEntry[] = [make(FreeTask), make(EggTask), make(ChopsticksTask), make(PenTask), make(OrangeTask), make(GuitarTask)];

export function taskById(id: TaskId) {
  return TASKS.find((t) => t.meta.id === id) ?? TASKS[0];
}

/** Local records: best result per (task, hand). */
const KEY = 'ths.records.v1';
export interface RecordEntry {
  score: number;
  record: string;
  success: boolean;
}
export function loadRecords(): Record<string, RecordEntry> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}
export function saveRecord(task: TaskId, hand: string, r: RecordEntry) {
  const all = loadRecords();
  const k = `${task}:${hand}`;
  const prev = all[k];
  if (!prev || (r.success && !prev.success) || (r.success === prev.success && r.score > prev.score)) {
    all[k] = r;
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      /* storage may be unavailable */
    }
    return true;
  }
  return false;
}
