export const rates = { EUR: 100, USD: 90, GBP: 115, km: 42 };
export type Unit = keyof typeof rates;
export const units = Object.keys(rates) as Unit[];
export const limit = 20;
export const financeAt = 10_000;

export interface Line {
  key: string;
  unit: Unit;
  quantity: string;
  receipt: string;
}

export interface Draft {
  lines: Line[];
}

export type Reviewer = 'Manager' | 'Finance';
export type Stage = 'Editing' | Reviewer | 'Paid';

export interface Claim {
  lines: (Omit<Line, 'receipt'> & { receipt?: string; cents: number })[];
  cents: number;
  approvals: Reviewer[];
}

export interface Options {
  opens?: Draft;
  save(draft: Draft): void;
  pay(claim: Claim): void;
}

export function blank(key: string): Line {
  return { key, unit: 'EUR', quantity: '', receipt: '' };
}
