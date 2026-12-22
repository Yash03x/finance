import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Evidence, Posting } from '../../../shared/explore';
import type { Book } from '../../../shared/types';
import { ask } from '../../../shared/questions';
import { EmptyState, Panel } from '../../components/ui';
import { IconChevron, IconSearch } from '../../components/icons';
import { displayDate, eur, formatMonth, inr, moneyColor } from '../../lib/format';

export const value = (n: number, book: Book = 'EU') => (book === 'EU' ? eur(n / 100) : inr(n / 100));

export function EvidenceRows({ rows }: { rows: Posting[] }) {
  const [limit, more] = useState(12);
  return rows.length ? (
    <div>
      <ul className="evidence-list">
        {rows.slice(0, limit).map((t) => (
          <li key={t.id}>
            <time dateTime={t.date}>{displayDate(t.date)}</time>
            <div>
              <p>{t.label}</p>
              <p className="plan-note">
                {t.account} · {t.category}
              </p>
            </div>
            <strong className={moneyColor(t.amount)}>{value(t.amount, t.book)}</strong>
          </li>
        ))}
      </ul>
      {limit < rows.length && (
        <button className="text-link py-3" onClick={() => more(limit + 40)}>
          Show {Math.min(40, rows.length - limit)} more · {rows.length - limit} remaining
        </button>
      )}
    </div>
  ) : (
    <p className="plan-note">No matching entries in the selected period.</p>
  );
}

export function Drill({
  title,
  total,
  rows,
  helper,
}: {
  title: string;
  total: string;
  rows: Posting[];
  helper?: string;
}) {
  const [open, toggle] = useState(false);
  return (
    <details className="evidence-details" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        <span>
          {title}
          {helper && <small>{helper}</small>}
        </span>
        <strong>{total}</strong>
      </summary>
      {open && <EvidenceRows rows={rows} />}
    </details>
  );
}

const samples = [
  'How much did I spend this month?',
  'Biggest purchase last month',
  'Dining outside trips this year',
  'How often did I buy groceries this year?',
  'What were my refunds this year?',
];

export function Ask({ evidence }: { evidence: Evidence }) {
  const [book, choose] = useState<Book>('EU');
  const [query, edit] = useState(samples[0]);
  const [submitted, set] = useState(query);
  const [showSamples, setShowSamples] = useState(false);
  const through = evidence.through[book];
  const hit = useMemo(() => ask(evidence.rows, submitted, book, through), [evidence, submitted, book, through]);
  const term = hit?.term;
  const period = hit?.period.length === 7 ? formatMonth(hit.period) : hit?.period;
  return (
    <>
      <section className="ask-area">
        <form
          className="ask-form"
          onSubmit={(e) => {
            e.preventDefault();
            set(query.trim());
          }}
        >
          <select
            className="input"
            value={book}
            onChange={(e) => choose(e.target.value as Book)}
            aria-label="Ledger book"
          >
            <option value="EU">Europe · EUR</option>
            <option value="IN">India · INR</option>
          </select>
          <input
            type="search"
            aria-label="Ask the ledger"
            className="input"
            value={query}
            maxLength={200}
            autoComplete="off"
            placeholder="Try a category, merchant or month…"
            onChange={(e) => edit(e.target.value)}
          />
          <button type="submit" className="btn-primary" disabled={!query.trim()}>
            <IconSearch className="h-4 w-4" />
            Ask
          </button>
        </form>
        <button type="button" className="text-link ask-examples" aria-controls="example-questions"
          aria-expanded={showSamples} onClick={() => setShowSamples(!showSamples)}>
          Example questions
          <IconChevron className={'h-4 w-4 ' + (showSamples ? '-rotate-90' : 'rotate-90')} />
        </button>
        <div id="example-questions" className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
          {samples.map((q) => (
            <button
              type="button"
              key={q}
              className="text-link text-[13px] py-2"
              onClick={() => {
                edit(q);
                set(q);
              }}
            >
              {q}
            </button>
          ))}
        </div>
      </section>
      <div className="forecast-split">
        {!through ? (
          <EmptyState title="No entries for this book" hint="Choose another ledger." />
        ) : hit ? (
          <Panel
            title={hit.label}
            actions={
              <span className="plan-note">
                {period} · {hit.scope}
              </span>
            }
          >
            <div className="plan-lead" role="status">
              <p>
                <strong>{hit.count ? hit.rows.length : value(hit.total, book)}</strong>
                {hit.count
                  ? ' matches totaling ' + value(hit.total, book)
                  : ' across ' + hit.rows.length + (hit.rows.length === 1 ? ' entry' : ' entries')}
              </p>
              <p className="plan-note">{submitted}</p>
              <p className="plan-note">
                {book === 'EU' ? 'EUR' : 'INR'} · Through {displayDate(through)}
                {term ? ' · Matched “' + term + '” in merchant, account or category' : ''}
              </p>
            </div>
            <EvidenceRows rows={hit.rows} key={book + submitted} />
          </Panel>
        ) : (
          <EmptyState
            title="I couldn’t match that question"
            hint="Try one category or merchant and one period, such as “Dining last month”. For a future payment, open the purchase check."
          />
        )}
        <aside className="plan-stack" aria-labelledby="questions-help">
          <div className="reading">
            <h2 id="questions-help" className="section-title mb-3">What you can ask</h2>
            <p>
              Search posted purchases, refunds, income or outgoing transfers. Add a merchant, account or category,
              then a month or year.
            </p>
            <p className="plan-note mt-3">
              A spending total subtracts credits. A count or largest purchase uses debits only. “Outside trips”
              removes just the assigned share.
            </p>
            <p className="plan-note mt-3">
              Questions run locally against the selected book. Relative dates follow its latest records. Holds are
              excluded.
            </p>
          </div>
          <div className="forecast-cap">
            <h2 className="section-title mb-3">Looking ahead?</h2>
            <div className="grid gap-3 justify-items-start">
              <Link className="text-link" to="/forecast/purchase">
                Can I afford a purchase?
              </Link>
              <Link className="text-link" to="/forecast/calendar">
                When does checking run low?
              </Link>
              <Link className="text-link" to="/forecast/travel">
                How many trips fit?
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
