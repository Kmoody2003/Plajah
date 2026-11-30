// templates — starter charts of accounts. Numbering follows the common convention: 1xxx assets,
// 2xxx liabilities, 3xxx equity / net assets, 4xxx income, 5xxx+ expenses. Every template is a
// starting point: accounts can be renamed, added or made inactive.

import type { Account, AccountSubtype, AccountType, Books, BooksKind } from './model';
import { emptyBooks } from './ledger';

type T = [number: string, name: string, type: AccountType, subtype: AccountSubtype, extra?: Partial<Account>];

const COMMON_ASSETS: T[] = [
  ['1000', 'Checking', 'asset', 'cash'],
  ['1010', 'Savings', 'asset', 'cash'],
  ['1020', 'Petty cash', 'asset', 'cash'],
  ['1100', 'Accounts receivable', 'asset', 'receivable'],
  ['1200', 'Prepaid expenses', 'asset', 'current_asset'],
  ['1500', 'Equipment', 'asset', 'fixed_asset'],
  ['1590', 'Accumulated depreciation', 'asset', 'accumulated_depreciation'],
];
const COMMON_LIABILITIES: T[] = [
  ['2000', 'Accounts payable', 'liability', 'payable'],
  ['2100', 'Payroll liabilities', 'liability', 'current_liability'],
  ['2200', 'Sales tax payable', 'liability', 'current_liability'],
  ['2500', 'Loans payable', 'liability', 'long_term_liability'],
];

const CHURCH: T[] = [
  ...COMMON_ASSETS.filter(([n]) => n !== '1100'),
  ['1110', 'Pledges receivable', 'asset', 'receivable'],
  ['1510', 'Building', 'asset', 'fixed_asset'],
  ['1520', 'Land', 'asset', 'fixed_asset'],
  ...COMMON_LIABILITIES.filter(([n]) => n !== '2200'),
  ['2510', 'Mortgage payable', 'liability', 'long_term_liability'],
  ['3000', 'Net assets without donor restrictions', 'equity', 'net_assets'],
  ['3100', 'Net assets with donor restrictions', 'equity', 'net_assets', { restricted: true }],
  ['4000', 'Tithes and offerings', 'income', 'contributions', { taxLine: '990:VIII-1e' }],
  ['4100', 'Designated gifts', 'income', 'contributions', { restricted: true, taxLine: '990:VIII-1e' }],
  ['4200', 'Building fund', 'income', 'contributions', { restricted: true, taxLine: '990:VIII-1e' }],
  ['4300', 'Missions offerings', 'income', 'contributions', { restricted: true, taxLine: '990:VIII-1e' }],
  ['4400', 'Grants', 'income', 'contributions', { taxLine: '990:VIII-1e' }],
  ['4500', 'Event and program income', 'income', 'revenue', { taxLine: '990:VIII-2' }],
  ['4600', 'Facility rental', 'income', 'revenue'],
  ['4900', 'Interest and other income', 'income', 'other_income'],
  ['5000', 'Pastoral salaries', 'expense', 'payroll'],
  ['5005', 'Pastor housing allowance', 'expense', 'payroll', { description: 'US: excluded from the minister’s income tax (IRC §107), still subject to SECA.' }],
  ['5010', 'Staff wages', 'expense', 'payroll'],
  ['5050', 'Payroll taxes', 'expense', 'payroll'],
  ['5100', 'Benefits', 'expense', 'payroll'],
  ['5200', 'Mortgage interest and rent', 'expense', 'expense'],
  ['5300', 'Utilities', 'expense', 'expense'],
  ['5350', 'Building repairs and maintenance', 'expense', 'expense'],
  ['5400', 'Worship and ministry programs', 'expense', 'expense'],
  ['5450', 'Children and youth', 'expense', 'expense'],
  ['5500', 'Missions giving', 'expense', 'expense'],
  ['5550', 'Benevolence', 'expense', 'expense'],
  ['5600', 'Office and supplies', 'expense', 'expense'],
  ['5650', 'Technology and media', 'expense', 'expense'],
  ['5700', 'Insurance', 'expense', 'expense'],
  ['5800', 'Depreciation', 'expense', 'depreciation_expense'],
  ['5900', 'Bank and processing fees', 'expense', 'expense'],
];

const NONPROFIT: T[] = [
  ...COMMON_ASSETS,
  ['1110', 'Grants receivable', 'asset', 'receivable'],
  ...COMMON_LIABILITIES.filter(([n]) => n !== '2200'),
  ['2300', 'Deferred revenue', 'liability', 'current_liability'],
  ['3000', 'Net assets without donor restrictions', 'equity', 'net_assets'],
  ['3100', 'Net assets with donor restrictions', 'equity', 'net_assets', { restricted: true }],
  ['4000', 'Individual contributions', 'income', 'contributions', { taxLine: '990:VIII-1f' }],
  ['4050', 'Restricted contributions', 'income', 'contributions', { restricted: true, taxLine: '990:VIII-1f' }],
  ['4100', 'Foundation grants', 'income', 'contributions', { taxLine: '990:VIII-1f' }],
  ['4150', 'Government grants', 'income', 'contributions', { taxLine: '990:VIII-1e' }],
  ['4200', 'Program service revenue', 'income', 'revenue', { taxLine: '990:VIII-2' }],
  ['4300', 'Fundraising events', 'income', 'revenue', { taxLine: '990:VIII-8' }],
  ['4400', 'In-kind contributions', 'income', 'contributions', { taxLine: '990:VIII-1g' }],
  ['4900', 'Investment and other income', 'income', 'other_income'],
  ['5000', 'Salaries and wages', 'expense', 'payroll', { taxLine: '990:IX-7' }],
  ['5050', 'Payroll taxes', 'expense', 'payroll', { taxLine: '990:IX-10' }],
  ['5100', 'Employee benefits', 'expense', 'payroll', { taxLine: '990:IX-9' }],
  ['5200', 'Program supplies', 'expense', 'expense'],
  ['5250', 'Contract services', 'expense', 'expense', { taxLine: '990:IX-11g' }],
  ['5300', 'Rent and occupancy', 'expense', 'expense', { taxLine: '990:IX-16' }],
  ['5400', 'Travel', 'expense', 'expense', { taxLine: '990:IX-17' }],
  ['5500', 'Grants to others', 'expense', 'expense', { taxLine: '990:IX-1' }],
  ['5600', 'Office and supplies', 'expense', 'expense', { taxLine: '990:IX-13' }],
  ['5650', 'Technology', 'expense', 'expense', { taxLine: '990:IX-14' }],
  ['5700', 'Insurance', 'expense', 'expense', { taxLine: '990:IX-23' }],
  ['5750', 'Fundraising costs', 'expense', 'expense'],
  ['5800', 'Depreciation', 'expense', 'depreciation_expense', { taxLine: '990:IX-22' }],
  ['5900', 'Bank and processing fees', 'expense', 'expense'],
];

const BUSINESS: T[] = [
  ...COMMON_ASSETS,
  ['1300', 'Inventory', 'asset', 'current_asset'],
  ...COMMON_LIABILITIES,
  ['2300', 'Credit card', 'liability', 'current_liability'],
  ['3000', 'Owner’s equity', 'equity', 'equity'],
  ['3100', 'Owner draws', 'equity', 'equity'],
  ['4000', 'Sales', 'income', 'revenue'],
  ['4100', 'Service income', 'income', 'revenue'],
  ['4900', 'Other income', 'income', 'other_income'],
  ['5000', 'Cost of goods sold', 'expense', 'cost_of_sales'],
  ['6000', 'Wages', 'expense', 'payroll'],
  ['6050', 'Payroll taxes', 'expense', 'payroll'],
  ['6100', 'Rent', 'expense', 'expense'],
  ['6200', 'Utilities', 'expense', 'expense'],
  ['6300', 'Advertising', 'expense', 'expense'],
  ['6400', 'Office and supplies', 'expense', 'expense'],
  ['6500', 'Software and subscriptions', 'expense', 'expense'],
  ['6600', 'Insurance', 'expense', 'expense'],
  ['6700', 'Professional fees', 'expense', 'expense'],
  ['6800', 'Depreciation', 'expense', 'depreciation_expense'],
  ['6900', 'Bank and processing fees', 'expense', 'expense'],
];

const CREATOR: T[] = [
  ['1000', 'Checking', 'asset', 'cash'],
  ['1010', 'Savings', 'asset', 'cash'],
  ['1100', 'Platform earnings receivable', 'asset', 'receivable'],
  ['1500', 'Equipment', 'asset', 'fixed_asset'],
  ['1590', 'Accumulated depreciation', 'asset', 'accumulated_depreciation'],
  ['2000', 'Collaborator payouts owed', 'liability', 'payable'],
  ['2200', 'Sales tax payable', 'liability', 'current_liability'],
  ['2300', 'Credit card', 'liability', 'current_liability'],
  ['3000', 'Owner’s equity', 'equity', 'equity'],
  ['3100', 'Owner draws', 'equity', 'equity'],
  ['4000', 'Store and merch sales', 'income', 'revenue'],
  ['4100', 'Subscriptions and memberships', 'income', 'revenue'],
  ['4200', 'Sponsorships', 'income', 'revenue'],
  ['4300', 'Music and media royalties', 'income', 'revenue'],
  ['4400', 'Tips and donations', 'income', 'revenue'],
  ['4500', 'Services and commissions', 'income', 'revenue'],
  ['5000', 'Cost of merch', 'expense', 'cost_of_sales'],
  ['5100', 'Collaborator splits', 'expense', 'cost_of_sales'],
  ['6000', 'Platform and processing fees', 'expense', 'expense'],
  ['6100', 'Software and AI tools', 'expense', 'expense'],
  ['6200', 'Studio and gear', 'expense', 'expense'],
  ['6300', 'Advertising', 'expense', 'expense'],
  ['6400', 'Travel', 'expense', 'expense'],
  ['6800', 'Depreciation', 'expense', 'depreciation_expense'],
];

// Film production (docs/film-production-books.md §6.1). Costs build up in 1400 while the film is made (or post
// to 6200 for shorts that expense as they go); the detail lives on each line's film tag, not in more accounts.
const FILM: T[] = [
  ['1000', 'Production bank account', 'asset', 'cash'],
  ['1020', 'Petty cash', 'asset', 'cash'],
  ['1100', 'Accounts receivable', 'asset', 'receivable'],
  ['1150', 'Tax credit receivable', 'asset', 'receivable'],
  ['1400', 'Film costs — in production', 'asset', 'other_asset'],
  ['1410', 'Petty cash floats (crew)', 'asset', 'current_asset'],
  ['1420', 'Deposits', 'asset', 'current_asset'],
  ['2000', 'Accounts payable', 'liability', 'payable'],
  ['2150', 'Payroll clearing', 'liability', 'current_liability'],
  ['2300', 'Credit card', 'liability', 'current_liability'],
  ['2400', 'Pre-sale deposits', 'liability', 'current_liability'],
  ['2500', 'Loans payable', 'liability', 'long_term_liability'],
  ['3000', 'Investor equity', 'equity', 'equity'],
  ['3100', 'Producer contributions', 'equity', 'equity'],
  ['4000', 'Film revenue', 'income', 'revenue'],
  ['4100', 'Grants', 'income', 'contributions'],
  ['6100', 'Financing costs', 'expense', 'other_expense'],
  ['6200', 'Film production costs (expensed)', 'expense', 'expense'],
];

const TEMPLATES: Record<BooksKind, T[]> = { church: CHURCH, nonprofit: NONPROFIT, business: BUSINESS, creator: CREATOR, film: FILM };

export const TEMPLATE_LABELS: Record<BooksKind, string> = {
  church: 'Church or ministry',
  nonprofit: 'Nonprofit',
  business: 'Small business',
  creator: 'Creator',
  film: 'Film production',
};

/** New books with a starter chart of accounts. Ids are the account numbers, so they're readable and stable. */
export function booksFromTemplate(kind: BooksKind, name: string, currency = 'USD', fiscalYearStartMonth = 1): Books {
  const b = emptyBooks(name, kind, currency, fiscalYearStartMonth);
  const seen = new Set<string>();
  const accounts: Account[] = [];
  for (const [number, nm, type, subtype, extra] of TEMPLATES[kind]) {
    if (seen.has(number)) continue;
    seen.add(number);
    accounts.push({ id: `a${number}`, number, name: nm, type, subtype, ...(extra ?? {}) });
  }
  accounts.sort((x, y) => x.number.localeCompare(y.number, undefined, { numeric: true }));
  return { ...b, accounts };
}
