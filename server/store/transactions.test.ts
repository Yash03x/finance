import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { getTransactions } from './core';
import {
  bulkDeleteTransactions, createTransfer, deleteTransaction, deleteTransfer, getDeletedTransactions, getTransferByGroup,
  linkTransferLegs, purgeDeleted, reclassifyTransferToExpense, restoreTransactions, updateTransfer,
} from './transactions';

let db: Db;
useTestDatabase(database => {
  db = database;
  db.exec(`INSERT INTO accounts (id, name, type, book, currency) VALUES
    (1,'Card','credit_card','EU','EUR'), (2,'Wallet','wallet','EU','EUR'),
    (3,'Current','current','EU','EUR'), (4,'Rupees','current','IN','INR')`);
});
afterEach(() => {
  vi.useRealTimers();
});

const move = { from_account_id: 1, to_account_id: 2, amount: 25, date: '2032-03-05', description: 'Top up' };

describe('transfer trash', () => {
  it.each(['source', 'destination', 'fee'])('restores the entire deletion from its %s only', (part) => {
    const { legs, fee, transfer_group_id: group } = createTransfer(db, { ...move, fee: 1 });
    const another = createTransfer(db, move);
    deleteTransfer(db, another.transfer_group_id);
    const { ids } = deleteTransaction(db, legs[0].id);
    expect(ids).toHaveLength(3);
    expect(getTransferByGroup(db, group).legs).toEqual([]);
    restoreTransactions(db, [part === 'fee' ? fee!.id : legs[part === 'source' ? 0 : 1].id]);
    expect(getTransferByGroup(db, group)).toMatchObject({ legs, fee });
    expect(getDeletedTransactions(db)).toHaveLength(2);
  });

  it('handles a bulk selection that lists the fee before its transfer', () => {
    const { legs, fee } = createTransfer(db, { ...move, fee: 1 });
    bulkDeleteTransactions(db, [fee!.id, legs[0].id]);
    restoreTransactions(db, [legs[0].id]);
    expect(getDeletedTransactions(db)).toHaveLength(0);
  });

  it('keeps a separately deleted fee in trash even when both actions occur in one millisecond', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { legs, fee, transfer_group_id: group } = createTransfer(db, { ...move, fee: 1 });
    deleteTransaction(db, fee!.id);
    deleteTransfer(db, group);
    restoreTransactions(db, [legs[0].id]);
    expect(getTransferByGroup(db, group)).toMatchObject({ legs, fee: null });
    expect(getDeletedTransactions(db)).toEqual([expect.objectContaining({ id: fee!.id })]);
  });

  it('does not restore a superseded fee alongside its replacement', () => {
    const { transfer_group_id: group, fee } = createTransfer(db, { ...move, fee: 1 });
    updateTransfer(db, group, { ...move, fee: null });
    updateTransfer(db, group, { ...move, fee: 3 });
    expect(() => restoreTransactions(db, [fee!.id])).toThrow(/fee/);
    expect(getTransactions(db).filter(t => t.type === 'expense')).toHaveLength(1);
  });

  it('distinguishes an empty purge selection from emptying all trash', () => {
    const { transfer_group_id: group } = createTransfer(db, move);
    deleteTransfer(db, group);
    expect(purgeDeleted(db, [])).toEqual({ purged: 0 });
    expect(purgeDeleted(db)).toEqual({ purged: 2 });
  });
});

describe('editing transfers', () => {
  it('preserves both IDs, fee, notes, trip and reconciliation evidence on an edit', () => {
    const { legs, fee, transfer_group_id: group } = createTransfer(db, { ...move, fee: 1, notes: 'Keep' });
    db.exec(`INSERT INTO trips (id,name) VALUES (1,'Trip');
      UPDATE transactions SET trip_id=1, statement_cycle_start='2032-03-01';
      INSERT INTO balance_checks (id,account_id,date,stated_balance) VALUES (1,1,'2032-03-05',10);
      INSERT INTO card_statements (id,card_account_id,statement_month) VALUES (1,1,'2032-03');`);
    db.prepare("INSERT INTO balance_check_exclusions VALUES (1,?,'Later charge')").run(fee!.id);
    db.prepare("INSERT INTO card_statement_entries VALUES (1,1,1,?,-25,'2032-03-05',NULL,'Top up')").run(legs[0].id);
    db.prepare(`INSERT INTO card_authorizations (account_id,date,amount,description,observed_on,source_key,status,posted_transaction_id)
      VALUES (1,'2032-03-05',-25,'Top up','2032-03-05','test','posted',?)`).run(legs[0].id);
    const edited = updateTransfer(db, group, { ...move, description: 'Corrected', fee: 2 });
    expect(edited.legs).toMatchObject(legs.map(l => ({
      id: l.id, notes: 'Keep', description: 'Corrected', trip_id: 1, statement_cycle_start: '2032-03-01',
    })));
    expect(edited.fee).toMatchObject({ id: fee!.id, amount: -2, trip_id: 1 });
    expect(db.prepare('SELECT transaction_id FROM balance_check_exclusions').get().transaction_id).toBe(fee!.id);
    expect(db.prepare('SELECT transaction_id FROM card_statement_entries').get().transaction_id).toBe(legs[0].id);
    expect(db.prepare('SELECT posted_transaction_id FROM card_authorizations').get().posted_transaction_id).toBe(legs[0].id);
  });

  it('retains independently recorded posting dates and descriptions when the editor echoes the source', () => {
    const { transfer_group_id: group, legs } = createTransfer(db, move);
    db.prepare(`UPDATE transactions SET date='2032-03-06', description='Incoming credit', notes='Settled'
      WHERE id=?`).run(legs[1].id);
    const edited = updateTransfer(db, group, { ...move, fee: 1 });
    expect(edited.legs[1]).toMatchObject({ date: '2032-03-06', description: 'Incoming credit', notes: 'Settled' });
  });

  it('rejects reclassification that would erase destination evidence', () => {
    const { transfer_group_id: group, legs } = createTransfer(db, move);
    db.exec("INSERT INTO balance_checks (id,account_id,date,stated_balance) VALUES (1,2,'2032-03-05',10)");
    db.prepare("INSERT INTO balance_check_exclusions VALUES (1,?,'Later charge')").run(legs[1].id);
    expect(() => reclassifyTransferToExpense(db, group)).toThrow(/linked/);
    expect(getTransferByGroup(db, group).legs).toEqual(legs);
  });

  it('adds, retains and explicitly removes a fee without losing its history', () => {
    const { transfer_group_id: group, legs } = createTransfer(db, move);
    const edited = updateTransfer(db, group, { ...move, from_account_id: 3, amount: 30, fee: 1.25 });
    expect(edited.legs).toMatchObject([{ id: legs[0].id, account_id: 3, amount: -30 }, { id: legs[1].id, amount: 30 }]);
    expect(edited.fee).toMatchObject({ account_id: 3, amount: -1.25 });
    expect(updateTransfer(db, group, move).fee).toMatchObject({ id: edited.fee!.id, account_id: 1 });
    expect(updateTransfer(db, group, { ...move, fee: null }).fee).toBeNull();
    expect(getDeletedTransactions(db)).toMatchObject([{ id: edited.fee!.id }]);
  });

  it.each(['partial', 'extra', 'unbalanced', 'deleted'])('leaves a %s group untouched', (kind) => {
    const { legs, transfer_group_id: group } = createTransfer(db, move);
    if (kind === 'partial') db.prepare('UPDATE transactions SET deleted_at=? WHERE id=?').run('earlier', legs[1].id);
    if (kind === 'extra') db.prepare("INSERT INTO transactions (account_id,type,date,amount,transfer_group_id) VALUES (1,'income','2032-03-05',5,?)").run(group);
    if (kind === 'unbalanced') db.prepare('UPDATE transactions SET amount=50 WHERE id=?').run(legs[1].id);
    if (kind === 'deleted') deleteTransfer(db, group);
    const before = db.prepare('SELECT * FROM transactions ORDER BY id').all();
    expect(() => updateTransfer(db, group, move)).toThrow();
    expect(() => reclassifyTransferToExpense(db, group)).toThrow();
    expect(db.prepare('SELECT * FROM transactions ORDER BY id').all()).toEqual(before);
  });

  it('reclassifies a complete pair once and keeps the original source and fee IDs', () => {
    const { legs, fee, transfer_group_id: group } = createTransfer(db, { ...move, fee: 1 });
    expect(reclassifyTransferToExpense(db, group)).toMatchObject({
      id: legs[0].id, transfer_group_id: null, type: 'expense', category: 'India Remittance', amount: -25,
    });
    expect(getTransactions(db).map(t => t.id)).toEqual([fee!.id, legs[0].id]);
  });

  it('rejects cross-book creation, edits and matching without changing either book', () => {
    const cross = { ...move, to_account_id: 4 };
    expect(() => createTransfer(db, cross)).toThrow();
    const { legs, transfer_group_id: group } = createTransfer(db, move);
    expect(() => updateTransfer(db, group, cross)).toThrow();
    expect(getTransferByGroup(db, group).legs).toEqual(legs);
    db.exec('UPDATE transactions SET transfer_group_id=NULL');
    db.prepare('UPDATE transactions SET account_id=4 WHERE id=?').run(legs[1].id);
    expect(() => linkTransferLegs(db, legs.map(l => l.id))).toThrow();
  });
});
