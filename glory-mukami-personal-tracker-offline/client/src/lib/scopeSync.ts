/**
 * What a device remembers about each page's saved data, so that syncing never
 * replaces newer work with older work.
 *
 * "edited" means this device holds changes the account has not received yet:
 * they are sent before anything is taken from the account. "guest" means the
 * data was written before anyone signed in: the account's own copy wins, and
 * the guest copy is only used when the account has nothing for that page.
 */

export type ScopeMark = "edited" | "guest" | null;

const DATA = "glory-personal-tracker:";
const MARK = "glory-personal-tracker-sync:";
const CLAIM = "glory-personal-tracker-device:guest-claimed";

export const scopeKey = (scope: string, owner: string) => `${DATA}${scope}:${owner}`;
const markKey = (scope: string, owner: string) => `${MARK}${scope}:${owner}`;

export function readMark(scope: string, owner: string): ScopeMark {
  return localStorage.getItem(markKey(scope, owner)) as ScopeMark;
}

export function writeMark(scope: string, owner: string, mark: ScopeMark): void {
  if (mark) localStorage.setItem(markKey(scope, owner), mark);
  else localStorage.removeItem(markKey(scope, owner));
}

/** Page scopes saved on this device for one owner. */
export function localScopes(owner: string): string[] {
  const scopes: string[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(DATA) || !key.endsWith(`:${owner}`)) continue;
    const scope = key.slice(DATA.length, -(owner.length + 1));
    // The record store's own keys are synced by the record engine.
    if (/^[a-z0-9][a-z0-9_-]*$/i.test(scope) && !/^(records|preferences|sync)$/.test(scope)) {
      scopes.push(scope);
    }
  }
  return scopes;
}

/**
 * Hands what was written without an account to the first account that signs in
 * on this device. Copies rather than moves, so nothing can be lost.
 */
export function claimGuestScopes(owner: string): boolean {
  const claimedBy = localStorage.getItem(CLAIM);
  if (claimedBy) return claimedBy === owner;
  for (const scope of localScopes("guest")) {
    if (localStorage.getItem(scopeKey(scope, owner)) !== null) continue;
    localStorage.setItem(scopeKey(scope, owner), localStorage.getItem(scopeKey(scope, "guest"))!);
    writeMark(scope, owner, "guest");
  }
  localStorage.setItem(CLAIM, owner);
  return true;
}
