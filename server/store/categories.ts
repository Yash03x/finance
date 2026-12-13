// Data-access layer: categories.

import type { Db } from '../db';
import type { Category } from '../../shared/types';
import { HttpError } from './core';

// ---- Categories ------------------------------------------------------------

export function getCategories(db: Db): Category[] {
  return db.prepare('SELECT * FROM categories ORDER BY kind, sort_order, name').all() as Category[];
}
export function createCategory(db: Db, c: Partial<Category>): Category {
  const info = db
    .prepare('INSERT INTO categories (name, kind, sort_order) VALUES (?, ?, ?)')
    .run(c.name ?? 'New', c.kind ?? 'expense', c.sort_order ?? 99);
  return db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid) as Category;
}
export function updateCategory(db: Db, id: number, c: Partial<Category>): Category {
  const cur = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Category;
  if (!cur) throw new HttpError(404, 'Category not found');
  const newName = c.name ?? cur.name;
  db.transaction(() => {
    db.prepare('UPDATE categories SET name=?, kind=?, sort_order=? WHERE id=?').run(
      newName,
      c.kind ?? cur.kind,
      c.sort_order ?? cur.sort_order,
      id,
    );
    // Cascade the rename onto every transaction using the old name (category is free text).
    if (newName !== cur.name) {
      db.prepare('UPDATE transactions SET category=? WHERE category=?').run(newName, cur.name);
    }
  });
  return db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Category;
}

/** Merge one category into another: retag its transactions, then remove it. */
export function mergeCategory(db: Db, fromId: number, toId: number): { moved: number } {
  const from = db.prepare('SELECT * FROM categories WHERE id = ?').get(fromId) as Category;
  const to = db.prepare('SELECT * FROM categories WHERE id = ?').get(toId) as Category;
  if (!from || !to) throw new HttpError(404, 'Category not found');
  let moved = 0;
  db.transaction(() => {
    moved = db.prepare('UPDATE transactions SET category=? WHERE category=?').run(to.name, from.name).changes;
    db.prepare('DELETE FROM categories WHERE id = ?').run(fromId);
  });
  return { moved };
}
export function deleteCategory(db: Db, id: number): void {
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
}
