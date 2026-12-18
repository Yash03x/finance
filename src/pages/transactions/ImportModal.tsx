import { useEffect, useMemo, useState } from 'react';
import Papa from 'papaparse';
import { api } from '../../api/client';
import type { AccountWithBalance, ImportRow, ImportVerdict } from '../../api/client';
import { Badge, Field, Money, Spinner, ErrorNote } from '../../components/ui';
import { Modal } from '../../components/Modal';
import { formatDate } from '../../lib/format';
import { useToast } from '../../lib/toast';

import { EMPTY_MAPPING, computeRow, type AmountMode, type ColumnMapping } from '../../../shared/csvImport';

export function ImportModal({
  accounts,
  onClose,
  onImported,
}: {
  accounts: AccountWithBalance[];
  onClose: () => void;
  onImported: () => void;
}) {
  const [accountId, setAccountId] = useState(accounts[0] ? String(accounts[0].id) : '');
  const [sourceKey, setSourceKey] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [parsed, setParsed] = useState<Record<string, unknown>[]>([]);
  const [map, setMap] = useState<ColumnMapping>(EMPTY_MAPPING);
  const [defaultType, setDefaultType] = useState<'income' | 'expense'>('expense');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  // Dry-run preview: rows exactly as submitted + the server's per-row verdicts.
  const [preview, setPreview] = useState<{ rows: ImportRow[]; verdicts: ImportVerdict[] } | null>(null);
  const [overrides, setOverrides] = useState<Set<number>>(new Set()); // row indices to import anyway
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Any change to the inputs invalidates the previewed verdicts.
  useEffect(() => {
    setPreview(null);
    setOverrides(new Set());
    setDetailsOpen(false);
  }, [parsed, map, accountId, defaultType]);

  function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setParsing(true);
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        setParsing(false);
        const fields = res.meta.fields ?? [];
        setHeaders(fields);
        setParsed(res.data);
        // Heuristic defaults.
        const guess = (needles: string[]) =>
          fields.find((f) => needles.some((n) => f.toLowerCase().includes(n))) ?? '';
        setMap((prev) => ({
          ...prev,
          dateCol: prev.dateCol || guess(['date', 'datum', 'buchung']),
          descCol: prev.descCol || guess(['desc', 'text', 'verwendung', 'payee', 'reference', 'name']),
          amountCol: prev.amountCol || guess(['amount', 'betrag', 'value']),
        }));
        // Try to prefill a saved mapping (best-effort; overrides heuristics).
        if (accountId && sourceKey) {
          api.importer
            .getMapping(Number(accountId), sourceKey)
            .then((saved) => {
              if (saved && typeof saved === 'object') {
                const m = ('mapping' in saved ? (saved as any).mapping : saved) as Partial<ColumnMapping>;
                if (m && typeof m === 'object') setMap((prev) => ({ ...prev, ...m }));
              }
            })
            .catch(() => {
              /* no saved mapping — fine */
            });
        }
      },
      error: (err) => {
        setParsing(false);
        setError(err.message);
      },
    });
  }

  const previewRows = useMemo(() => parsed.slice(0, 10), [parsed]);
  const previewComputed = useMemo(
    () => previewRows.map((r) => computeRow(r, map)),
    [previewRows, map],
  );

  const validCount = useMemo(() => {
    let n = 0;
    for (const r of parsed) {
      const c = computeRow(r, map);
      if (c.date && Number.isFinite(c.amount)) n++;
    }
    return n;
  }, [parsed, map]);

  const canImport =
    !!accountId &&
    !!map.dateCol &&
    (map.amountMode === 'single' ? !!map.amountCol : !!(map.debitCol || map.creditCol)) &&
    parsed.length > 0;

  function buildRows(): ImportRow[] {
    const importRows: ImportRow[] = [];
    for (const r of parsed) {
      const c = computeRow(r, map);
      if (!c.date || !Number.isFinite(c.amount)) continue; // skip empty/NaN date or amount
      importRows.push({
        date: c.date,
        description: c.description || null,
        amount: c.amount,
        fx_currency: map.currencyCol ? String(r[map.currencyCol] ?? '') || null : null,
      });
    }
    return importRows;
  }

  /** Step 1: dry run — the server checks every row inside a rolled-back transaction. */
  async function runPreview() {
    if (!canImport) return;
    setError(null);
    setImporting(true);
    try {
      const importRows = buildRows();
      if (importRows.length === 0) {
        setError('No importable rows with the current mapping.');
        return;
      }
      const res = await api.importer.run(Number(accountId), defaultType, importRows, { dry_run: true });
      setPreview({ rows: importRows, verdicts: res.verdicts ?? [] });
      setOverrides(new Set());
      setDetailsOpen(res.verdicts?.some((v) => v.status !== 'new') ?? false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  }

  /** Step 2: the real import, re-sending the exact previewed rows + overrides. */
  async function confirmImport() {
    if (!preview) return;
    setError(null);
    setImporting(true);
    try {
      if (sourceKey) {
        try {
          await api.importer.saveMapping(Number(accountId), sourceKey, map);
        } catch {
          /* mapping persistence is best-effort */
        }
      }
      const res = await api.importer.run(Number(accountId), defaultType, preview.rows, {
        overrides: [...overrides],
      });
      onImported();
      toast(`Imported ${res.imported} ${res.imported === 1 ? 'row' : 'rows'} · ${res.skipped} skipped`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  }

  const counts = useMemo(() => {
    const c = { new: 0, duplicate: 0, invalid: 0 };
    for (const v of preview?.verdicts ?? []) c[v.status]++;
    return c;
  }, [preview]);
  const toImport = counts.new + overrides.size;

  return (
    <Modal open onClose={onClose} title="Import CSV" wide busy={importing && !!preview}>
      <fieldset className="min-w-0 space-y-4" disabled={importing}>
        {/* Step 1: target account + source label */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Target account">
            <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Source label" hint="Use a distinct label for each bank format to reuse the mapping">
            <input
              className="input"
              value={sourceKey}
              placeholder="Bank / provider name"
              onChange={(e) => setSourceKey(e.target.value)}
            />
          </Field>
        </div>

        {/* Step 2: file */}
        <Field label="CSV file">
          <input
            type="file"
            accept=".csv,text/csv"
            className="input"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </Field>

        {parsing && <Spinner label="Parsing…" />}

        {headers.length > 0 && (
          <>
            {/* Step 4: column mapping */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Date column">
                <ColSelect value={map.dateCol} headers={headers} onChange={(v) => setMap((m) => ({ ...m, dateCol: v }))} />
              </Field>
              <Field label="Description column">
                <ColSelect value={map.descCol} headers={headers} onChange={(v) => setMap((m) => ({ ...m, descCol: v }))} />
              </Field>
              <Field label="Amount mode">
                <select
                  className="input"
                  value={map.amountMode}
                  onChange={(e) => setMap((m) => ({ ...m, amountMode: e.target.value as AmountMode }))}
                >
                  <option value="single">Single amount column</option>
                  <option value="split">Separate Debit / Credit</option>
                </select>
              </Field>

              {map.amountMode === 'single' ? (
                <Field label="Amount column">
                  <ColSelect
                    value={map.amountCol}
                    headers={headers}
                    onChange={(v) => setMap((m) => ({ ...m, amountCol: v }))}
                  />
                </Field>
              ) : (
                <>
                  <Field label="Debit (out) column">
                    <ColSelect
                      value={map.debitCol}
                      headers={headers}
                      onChange={(v) => setMap((m) => ({ ...m, debitCol: v }))}
                    />
                  </Field>
                  <Field label="Credit (in) column">
                    <ColSelect
                      value={map.creditCol}
                      headers={headers}
                      onChange={(v) => setMap((m) => ({ ...m, creditCol: v }))}
                    />
                  </Field>
                </>
              )}

              <Field label="Currency column (optional)">
                <ColSelect
                  value={map.currencyCol}
                  headers={headers}
                  onChange={(v) => setMap((m) => ({ ...m, currencyCol: v }))}
                />
              </Field>
              <Field label="Default type (for €0 / ambiguous rows)">
                <select
                  className="input"
                  value={defaultType}
                  onChange={(e) => setDefaultType(e.target.value as 'income' | 'expense')}
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
              </Field>
            </div>

            <label className="flex items-center gap-2 text-sm text-ink-l2 dark:text-ink-2">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-hairline-light2 accent-brass"
                checked={map.decimalComma}
                onChange={(e) => setMap((m) => ({ ...m, decimalComma: e.target.checked }))}
              />
              Decimal comma (de-DE numbers like 1.234,56)
            </label>

            {/* Step 5: preview */}
            <div>
              <div className="mb-1 text-xs font-medium text-ink-l2 dark:text-ink-2">
                Preview · {previewRows.length} of {parsed.length} {parsed.length === 1 ? 'row' : 'rows'} · {validCount} importable
              </div>
              <div className="rounded-ctl border border-hairline-light2 dark:border-hairline-2">
                <table className="w-full table-fixed text-sm [overflow-wrap:anywhere]" aria-label="CSV mapping preview">
                  <thead className="border-b border-hairline-light2 dark:border-hairline-2">
                    <tr>
                      <th className="th w-[36%] max-sm:px-2">Source</th>
                      <th className="th w-[36%] max-sm:px-2">Ledger</th>
                      <th className="th text-right max-sm:px-2">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((r, i) => {
                      const c = previewComputed[i];
                      const skip = <span className="text-neg-deep dark:text-neg">Skip</span>;
                      return (
                        <tr key={i} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                          <td className="td align-top max-sm:px-2">
                            <div className="mb-1 text-xs text-ink-l2 dark:text-ink-2">{String(r[map.dateCol] ?? '')}</div>
                            {String(r[map.descCol] ?? '')}
                          </td>
                          <td className="td align-top max-sm:px-2">
                            <div className="mb-1 text-xs text-ink-l2 dark:text-ink-2">{c.date || skip}</div>
                            {c.description}
                          </td>
                          <td className="td text-right align-top max-sm:px-2">
                            {Number.isFinite(c.amount) ? <Money value={c.amount} /> : skip}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* Step 6: dry-run verdicts */}
        {preview && (
          <div className="rounded-lg border border-hairline-light2 p-3 dark:border-hairline-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium text-ink-l1 dark:text-ink-1">Import check</span>
              <Badge tone="green">{counts.new} new</Badge>
              <Badge tone="amber">{counts.duplicate} duplicate{counts.duplicate === 1 ? '' : 's'}</Badge>
              <Badge tone="red">{counts.invalid} invalid</Badge>
              {counts.duplicate + counts.invalid > 0 && (
                <button
                  type="button"
                  className="btn-ghost px-2 py-1 text-xs"
                  aria-expanded={detailsOpen}
                  onClick={() => setDetailsOpen((o) => !o)}
                >
                  {detailsOpen ? 'Hide details' : 'Show details'}
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-ink-l2 dark:text-ink-2">
              No rows saved yet.{counts.duplicate > 0 && ' Matching dates, amounts and descriptions flag duplicates. Select “Import anyway” only for a separate purchase.'}
            </p>

            {detailsOpen && counts.duplicate + counts.invalid > 0 && (
              <div tabIndex={0} role="region" aria-label="Rows to review"
                className="mt-2 max-h-80 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
                <ul className="divide-y divide-hairline-light border-y border-hairline-light dark:divide-hairline dark:border-hairline">
                  {preview.verdicts.filter(v => v.status !== 'new').map(v => {
                    const row = preview.rows[v.index];
                    return <li key={v.index} className="grid items-start gap-x-4 gap-y-3 py-3 text-[13px] sm:grid-cols-[1fr_1fr_auto]">
                      <div>
                        <p className="mb-1 text-xs text-[var(--muted)]">Incoming row {v.index + 1} · {formatDate(row.date)}</p>
                        {row.description || '—'} <Money value={row.amount} />
                      </div>
                      {v.status === 'duplicate' ? <>
                        <div>
                          {v.existing ? <>
                            <p className="mb-1 text-xs text-[var(--muted)]">Entry #{v.existing.id} · {formatDate(v.existing.date)}</p>
                            {v.existing.description || '—'} <Money value={v.existing.amount} />
                          </> : <span className="text-warn-deep dark:text-warn">Duplicate in this file</span>}
                        </div>
                        <label className="flex min-h-10 cursor-pointer items-center gap-2">
                          <input type="checkbox" className="h-4 w-4 accent-brass"
                            checked={overrides.has(v.index)} aria-label={`Import row ${v.index + 1} anyway`}
                            onChange={e => {
                              const checked = e.target.checked;
                              setOverrides(prev => {
                                const next = new Set(prev);
                                if (checked) next.add(v.index);
                                else next.delete(v.index);
                                return next;
                              });
                            }} />
                          Import anyway
                        </label>
                      </> : <span className="text-neg-deep dark:text-neg sm:col-span-2">{v.reason ?? 'Invalid row'}</span>}
                    </li>;
                  })}
                </ul>
              </div>
            )}
          </div>
        )}

        {error && <ErrorNote error={error} />}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          {preview ? (
            <>
              <button
                type="button"
                className="btn-outline"
                onClick={() => {
                  setPreview(null);
                  setOverrides(new Set());
                }}
                disabled={importing}
              >
                Back
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={confirmImport}
                disabled={importing || toImport === 0}
              >
                {importing ? 'Importing…' : `Import ${toImport} ${toImport === 1 ? 'row' : 'rows'}`}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn-primary"
              onClick={runPreview}
              disabled={!canImport || parsing || importing}
            >
              {importing ? 'Checking…' : `Preview ${validCount} ${validCount === 1 ? 'row' : 'rows'}`}
            </button>
          )}
        </div>
      </fieldset>
    </Modal>
  );
}

function ColSelect({
  value,
  headers,
  onChange,
}: {
  value: string;
  headers: string[];
  onChange: (v: string) => void;
}) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— none —</option>
      {headers.map((h) => (
        <option key={h} value={h}>
          {h}
        </option>
      ))}
    </select>
  );
}
