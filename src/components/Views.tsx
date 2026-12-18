import { Link, useSearchParams } from 'react-router-dom';

/** Addressable sections within a page. Keep deep links and browser history
 * useful without giving these links the arrow-key behaviour of a tab widget. */
export function useViews(label: string, choices: Record<string, string>) {
  const [params] = useSearchParams();
  const first = Object.keys(choices)[0];
  const requested = params.get('view');
  const view = requested && Object.hasOwn(choices, requested) ? requested : first;
  const navigation = <nav aria-label={label} className="tab-strip mb-5">
    {Object.entries(choices).map(([key, text]) => {
      const next = new URLSearchParams(params);
      if (key === first) next.delete('view');
      else next.set('view', key);
      return <Link key={key} className="tab-link" to={{ search: next.toString() }}
        aria-current={key === view ? 'page' : undefined}>{text}</Link>;
    })}
  </nav>;
  return { view, navigation };
}
