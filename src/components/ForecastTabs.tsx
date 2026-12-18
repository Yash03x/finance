import { NavLink } from 'react-router-dom';

export function ForecastTabs() {
  return <nav aria-label="Forecast views" className="tab-strip mb-5">
    <NavLink end className="tab-link" to="/forecast">Payday plan</NavLink>
    <NavLink className="tab-link" to="/forecast/history">Monthly history</NavLink>
  </nav>;
}
