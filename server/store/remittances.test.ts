import { describe, expect, it } from 'vitest';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { createRemittance, getRemittances, updateRemittance } from './remittances';
import { remittanceKpis } from '../../shared/calc';
import { getYearlySummary } from './analytics';
import { exportAll, importAll } from './data';

let db: Db;
useTestDatabase(database => {
  db = database;
  db.prepare("INSERT INTO accounts (id,name,type,book) VALUES (1,'Transfer wallet','wallet','EU')").run();
  db.prepare("INSERT INTO transactions (date,account_id,type,amount) VALUES ('2032-05-08',1,'transfer',-200)").run();
});

describe('remittances with an unknown fee breakdown', () => {
  it('includes the full cost in rates and annual totals without counting it as known principal or fees', () => {
    const r = createRemittance(db, {date:'2032-05-08', unallocated_eur_cost:200, inr_received:19500.50});
    const data = getRemittances(db);
    expect(data.total_eur_cost).toBe(200);
    expect(data.blended_rate).toBeCloseTo(97.5025);
    expect(data.rows[0]).toMatchObject({id:r.id,total_eur_cost:200,unallocated_eur_cost:200,eur_sent:0,fee:0});
    expect(remittanceKpis(data.rows,'2032-06-02')).toMatchObject({allTimeSent:0,allTimeFees:0,unallocatedCount:1,unallocatedEurCost:200});
    expect(getYearlySummary(db)[0]).toMatchObject({eur_sent_india:200,inr_received:19500.50});
    const backup=exportAll(db,'2032-06-02');
    importAll(db,backup);
    expect(exportAll(db,'2032-06-02')).toEqual(backup);
  });
  it('preserves unknown status on an unrelated edit and resolves the split without double counting', () => {
    const r = createRemittance(db, {date:'2032-05-08', unallocated_eur_cost:200, inr_received:19500.50});
    updateRemittance(db,r.id,{notes:'Recipient confirmed'});
    expect(getRemittances(db).rows[0].unallocated_eur_cost).toBe(200);
    updateRemittance(db,r.id,{eur_sent:198.75,fee:1.25,unallocated_eur_cost:0});
    expect(getRemittances(db).total_eur_cost).toBe(200);
    expect(remittanceKpis(getRemittances(db).rows,'2032-06-02')).toMatchObject({allTimeSent:198.75,allTimeFees:1.25,unallocatedCount:0});
  });
  it('rejects totals mixed with a principal/fee split', () => {
    expect(()=>createRemittance(db,{date:'2032-05-08',eur_sent:200,unallocated_eur_cost:200})).toThrow(/either the total/);
    const r=createRemittance(db,{date:'2032-05-08',unallocated_eur_cost:200});
    expect(()=>updateRemittance(db,r.id,{fee:3})).toThrow(/either the total/);
  });
});
