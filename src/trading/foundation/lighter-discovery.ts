import { ReadBudget, VENUE_ENDPOINTS } from './public-adapters.ts';
import type { Environment } from './domain.ts';

export interface LighterAccountChoice { accountIndex: number; accountType: number; owner: string; status: number }
const budgets = new Map<Environment, ReadBudget>();

/** Public discovery only. A discovered account never grants execution permission. */
export async function discoverLighterAccounts(owner: string, environment: Environment, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<LighterAccountChoice[]> {
  if (!/^0x[\da-f]{40}$/i.test(owner) || !['mainnet', 'testnet'].includes(environment)) throw Error('Enter a valid public L1 wallet address and environment');
  owner = owner.toLowerCase();
  const budget = budgets.get(environment) ?? new ReadBudget(); budgets.set(environment, budget);
  const result = new Map<number, LighterAccountChoice>(), cursors = new Set<string>();
  let cursor = '';
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  for (let page = 0; page < 4; page++) {
    deadline.throwIfAborted(); budget.take();
    const response = await fetcher(`${VENUE_ENDPOINTS.lighter[environment]}/api/v1/accountsByL1Address?l1_address=${owner}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, {signal: deadline, cache: 'no-store'});
    if (!response.ok) throw Error(`Lighter account discovery unavailable (${response.status})`);
    const data = await response.json();
    if (data.code !== 200 || typeof data.l1_address !== 'string' || data.l1_address.toLowerCase() !== owner || !Array.isArray(data.sub_accounts) || data.sub_accounts.length > 100) throw Error('Lighter account discovery identity or response is invalid');
    for (const account of data.sub_accounts) {
      if (typeof account.l1_address !== 'string' || account.l1_address.toLowerCase() !== owner || !Number.isSafeInteger(account.index) || account.index < 0 || !Number.isInteger(account.account_type) || !Number.isInteger(account.status)) throw Error('Lighter returned an unverified account identity');
      const choice = {accountIndex: account.index, accountType: account.account_type, owner, status: account.status};
      const prior = result.get(choice.accountIndex);
      if (prior && JSON.stringify(prior) !== JSON.stringify(choice)) throw Error('Lighter account discovery returned conflicting identities');
      result.set(choice.accountIndex, choice);
      if (result.size > 100) throw Error('Account discovery limit reached; use the venue to review subaccounts');
    }
    if (data.next_cursor === undefined || data.next_cursor === null || data.next_cursor === '') return [...result.values()];
    if (typeof data.next_cursor !== 'string' || data.next_cursor.length > 1024 || cursors.has(data.next_cursor)) throw Error('Lighter account discovery returned an invalid pagination cursor');
    cursor = data.next_cursor; cursors.add(cursor);
  }
  throw Error('Account discovery page limit reached; no partial account list accepted');
}
