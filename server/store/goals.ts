// Data-access layer: savings goals.

import type { Db } from '../db';
import type { Goal } from '../../shared/types';
import { goalDerived } from '../../shared/calc';
import { HttpError, nn } from './core';

// ---- Goals -----------------------------------------------------------------

export function getGoals(db: Db, today: string) {
  const rows = db.prepare('SELECT * FROM goals ORDER BY id').all() as Goal[];
  return rows.map((g) => goalDerived(g, today));
}
export function createGoal(db: Db, g: Partial<Goal>): Goal {
  const info = db
    .prepare('INSERT INTO goals (name, target, saved, monthly_contribution, notes, is_seed) VALUES (?, ?, ?, ?, ?, 0)')
    .run(g.name ?? 'New goal', g.target ?? 0, g.saved ?? 0, g.monthly_contribution ?? 0, nn(g.notes ?? undefined));
  return db.prepare('SELECT * FROM goals WHERE id = ?').get(info.lastInsertRowid) as Goal;
}
export function updateGoal(db: Db, id: number, g: Partial<Goal>): Goal {
  const cur = db.prepare('SELECT * FROM goals WHERE id = ?').get(id) as Goal;
  if (!cur) throw new HttpError(404, 'Goal not found');
  db.prepare('UPDATE goals SET name=?, target=?, saved=?, monthly_contribution=?, notes=? WHERE id=?').run(
    g.name ?? cur.name,
    g.target ?? cur.target,
    g.saved ?? cur.saved,
    g.monthly_contribution ?? cur.monthly_contribution,
    g.notes === undefined ? cur.notes : nn(g.notes ?? undefined),
    id,
  );
  return db.prepare('SELECT * FROM goals WHERE id = ?').get(id) as Goal;
}
export function deleteGoal(db: Db, id: number): void {
  db.prepare('DELETE FROM goals WHERE id = ?').run(id);
}
