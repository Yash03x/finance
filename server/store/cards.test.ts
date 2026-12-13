import { describe, expect, it } from 'vitest';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { migrate } from '../migrations';
import { getStatements, getCardCycles } from './cards';
import { getAccountsWithBalances, getBalanceChecks, getCardAuthorizations } from './accounts';
import { getSummary, getDashboard, getOverview, getUpcoming, getYearlySummary } from './analytics';
import { getTransactions } from './core';
import { monthlySummary } from '../../shared/calc';
import { exportAll, importAll } from './data';

let db: Db;
useTestDatabase(database => {
  db = database;
  db.prepare("INSERT INTO accounts (id,name,type,cycle_day,book) VALUES (1,'Card','credit_card',3,'EU')").run();
});
function statement(id: number, close: string, opening: number, balance: number, entries: {id:number; amount:number; date:string; posted?:string}[]) {
  db.prepare('INSERT INTO card_statements (id,card_account_id,statement_month,statement_balance) VALUES (?,1,?,?)').run(id, close.slice(0,7), -balance);
  db.prepare('INSERT INTO card_statement_sources VALUES (?, ?, ?, NULL, ?, ?, ?, ?)').run(id, 'sha'+id, 'statement.pdf', close, opening, balance, entries.length);
  entries.forEach((e, i) => {
    db.prepare("INSERT INTO transactions (id,date,account_id,type,amount) VALUES (?,?,1,'expense',?)").run(e.id, e.date, e.amount);
    db.prepare('INSERT INTO card_statement_entries VALUES (?,?,1,?,?,?,?,?)').run(id,i+1,e.id,e.amount,e.date,e.posted ?? null,'source purchase');
  });
}

describe('statement-backed reconciliation', () => {
  it('scopes statements to their book and includes Indian opening balances', () => {
    statement(1,'2032-04-18',0,-100,[{id:1,amount:-100,date:'2032-04-13'}]);
    db.prepare("INSERT INTO accounts (id,name,type,currency,opening_balance,cycle_day,book) VALUES (2,'Indian card','credit_card','INR',-200,18,'IN')").run();
    db.prepare("INSERT INTO transactions (id,date,account_id,type,amount) VALUES (2,'2032-04-17',2,'expense',-50)").run();
    db.prepare("INSERT INTO card_statements (id,card_account_id,statement_month,statement_balance) VALUES (2,2,'2032-04',250)").run();
    db.prepare("INSERT INTO card_statement_sources VALUES (2,'in-sha','sample-inr.pdf','2032-03-19','2032-04-18',-200,-250,1)").run();
    db.prepare("INSERT INTO card_statement_entries VALUES (2,1,1,2,-50,'2032-04-17',NULL,'Purchase')").run();
    expect(getStatements(db).map(s => s.card_account_id)).toEqual([1]);
    expect(getStatements(db, 'IN')).toHaveLength(1);
    expect(getStatements(db, 'IN')[0]).toMatchObject({card_account_id:2,ledger_balance_asof:-250,ledger_delta:0,source_verified:true});
    expect(getStatements(db, 'all')).toHaveLength(2);
  });
  it('keeps Indian statement charges and due amounts out of euro summaries', () => {
    statement(1,'2032-04-18',0,-100,[{id:1,amount:-100,date:'2032-04-13'}]);
    const euroOutputs = () => ({
      summary: getSummary(db), dashboard: getDashboard(db, '2032-04'), overview: getOverview(db),
      upcoming: getUpcoming(db), yearly: getYearlySummary(db),
    });
    const before = euroOutputs();
    db.prepare("INSERT INTO accounts (id,name,type,currency,book) VALUES (2,'Indian card','credit_card','INR','IN')").run();
    db.prepare("INSERT INTO card_statements (card_account_id,statement_month,statement_balance,due_date,interest_charged,fees) VALUES (2,'2032-04',1234.50,'2032-05-05',12.25,4.75)").run();
    expect(euroOutputs()).toEqual(before);
  });
  it('keeps next-cycle purchases out of the previous close without inventing posting dates', () => {
    db.prepare('UPDATE accounts SET cycle_day=18 WHERE id=1').run();
    statement(1,'2032-04-18',0,-100,[{id:1,amount:-100,date:'2032-04-13'}]);
    db.prepare("INSERT INTO balance_checks (account_id,date,stated_balance) VALUES (1,'2032-04-18',-100)").run();
    db.prepare("INSERT INTO transactions (date,account_id,type,amount,statement_cycle_start) VALUES ('2032-04-18',1,'expense',-6.25,'2032-04-18')").run();
    expect(getStatements(db)[0]).toMatchObject({ledger_delta:0,source_verified:true});
    expect(getBalanceChecks(db)[0].drift).toBe(0);
    expect(getCardCycles(db,'2032-05-10')[0]).toMatchObject({spendThisCycle:6.25,balance:-106.25});
    expect(getTransactions(db)[0].date).toBe('2032-04-18');
  });
  it('reserves pending credit without including authorizations in settled balances or spending', () => {
    db.prepare('UPDATE accounts SET credit_limit=500 WHERE id=1').run();
    db.prepare("INSERT INTO transactions (date,account_id,type,amount) VALUES ('2032-05-05',1,'expense',-100)").run();
    db.prepare("INSERT INTO card_authorizations (account_id,date,amount,description,observed_on,source_key) VALUES (1,'2032-05-10',-20,'Sample hold','2032-05-10','hold-1')").run();
    expect(getAccountsWithBalances(db)[0]).toMatchObject({balance:-100,pending_balance:-20,balance_including_pending:-120,pending_as_of:'2032-05-10'});
    expect(getSummary(db).credit_cards[0]).toMatchObject({owed:100,pending:20,total_with_pending:120,available:380});
    expect(monthlySummary(getTransactions(db),'2032-05').spending).toBe(100);
    expect(getCardCycles(db,'2032-05-10')[0]).toMatchObject({pending:20,totalIncludingPending:120});
    db.prepare("INSERT INTO transactions (date,account_id,type,amount) VALUES ('2032-05-11',1,'expense',-20)").run();
    db.prepare("UPDATE card_authorizations SET status='posted',posted_transaction_id=2 WHERE source_key='hold-1'").run();
    expect(getCardAuthorizations(db)).toEqual([]);
    expect(getSummary(db).credit_cards[0]).toMatchObject({owed:120,pending:0,total_with_pending:120,available:380});
    expect(monthlySummary(getTransactions(db),'2032-05').spending).toBe(120);
  });
  it('preserves pending records and statement provenance in a backup round trip', () => {
    statement(1,'2032-04-18',0,-100,[{id:1,amount:-100,date:'2032-04-13'}]);
    db.prepare("INSERT INTO card_authorizations (account_id,date,amount,description,observed_on,source_key) VALUES (1,'2032-05-10',-20,'Sample hold','2032-05-10','hold-1')").run();
    const backup = exportAll(db,'2032-05-10');
    importAll(db,backup);
    migrate(db);
    expect(exportAll(db,'2032-05-10')).toEqual(backup);
    expect(getStatements(db)[0]).toMatchObject({ledger_delta:0,source_verified:true});
    expect(getCardAuthorizations(db)).toHaveLength(1);
  });
  it('uses statement membership for late-posted purchases without inventing posting dates', () => {
    statement(1,'2032-01-03',0,-100,[{id:1,amount:-100,date:'2032-01-01'}]);
    statement(2,'2032-02-03',-100,-120,[{id:2,amount:-20,date:'2032-01-02'}]);
    expect(getStatements(db).map(s => [s.ledger_delta,s.source_verified])).toEqual([[0,true],[0,true]]);
    expect(db.prepare('SELECT date FROM transactions WHERE id=2').get().date).toBe('2032-01-02');
  });
  it('uses explicit posting dates and includes repayments evidenced by the current account', () => {
    statement(1,'2032-04-18',0,-100,[{id:1,amount:-100,date:'2032-04-13',posted:'2032-04-14'}]);
    statement(2,'2032-05-18',0,-200,[{id:2,amount:-200,date:'2032-04-17',posted:'2032-04-19'}]);
    db.prepare("INSERT INTO transactions (id,date,account_id,type,amount) VALUES (3,'2032-04-21',1,'transfer',100)").run();
    expect(getStatements(db).map(s => s.ledger_delta)).toEqual([0,0]);
  });
  it('detects missing net-zero entries even when the closing balance still agrees', () => {
    statement(1,'2032-01-03',0,0,[{id:1,amount:-10,date:'2032-01-01'},{id:2,amount:10,date:'2032-01-01'}]);
    db.prepare("UPDATE transactions SET deleted_at='2032-05-03' WHERE id IN (1,2)").run();
    const [s] = getStatements(db);
    expect(s.ledger_delta).toBe(0);
    expect(s.source_verified).toBe(false);
    expect(s.source_matched_rows).toBe(0);
  });
  it('does not call a manual balance match source-verified and detects changed source amounts', () => {
    db.prepare("INSERT INTO card_statements (card_account_id,statement_month,statement_balance) VALUES (1,'2031-12',0)").run();
    statement(2,'2032-01-03',0,-10,[{id:1,amount:-10,date:'2032-01-01'}]);
    db.prepare('UPDATE transactions SET amount=-9 WHERE id=1').run();
    const [evidence, manual] = getStatements(db);
    expect(evidence.source_verified).toBe(false);
    expect(evidence.ledger_delta).toBe(1);
    expect(manual.source_verified).toBeNull();
  });
});

it('uses the intended close day again after a short month', () => {
  db.exec('UPDATE accounts SET cycle_day=31 WHERE id=1');
  expect(getCardCycles(db, '2032-02-01')[0]).toMatchObject({ cycleStart: '2032-01-31', cycleEnd: '2032-02-29' });
  expect(getCardCycles(db, '2032-02-29')[0]).toMatchObject({ cycleStart: '2032-02-29', cycleEnd: '2032-03-31' });
});
