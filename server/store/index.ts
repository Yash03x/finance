// Data-access layer barrel. All SQL lives in the modules below; route handlers
// call these functions and never touch SQL directly. Derived values are always
// computed via the shared pure calc engine so the server and the tests agree by
// construction. This re-exports the full public surface of the former store.ts
// so existing callers (`import ... from './store'`) keep working unchanged.

export * from './core';
export * from './accounts';
export * from './transactions';
export * from './categories';
export * from './cards';
export * from './remittances';
export * from './goals';
export * from './trips';
export * from './holdings';
export * from './analytics';
export * from './india';
export * from './insights';
export * from './data';
export * from './payday';
export * from './explore';
