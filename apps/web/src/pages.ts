import { useSyncExternalStore } from 'react';
import type { Role } from './session.js';

/** The first page of a role is where it lands. The administrator has one screen, so no pages. */
export const PAGES = {
  admin: [],
  ta: [
    { id: 'labs', title: 'Labs' },
    { id: 'review', title: 'Review' },
    { id: 'appeals', title: 'Appeals' },
    { id: 'students', title: 'Students' },
  ],
  student: [
    { id: 'labs', title: 'Labs' },
    { id: 'submissions', title: 'My submissions' },
  ],
} as const satisfies Record<Role, readonly { id: string; title: string }[]>;

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** The page named by the address, such as `#review`; an address the role does not have is its first page. */
export function usePage(role: Role | undefined): string {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => '',
  );
  const pages = role ? PAGES[role] : [];
  return (pages.find((page) => `#${page.id}` === hash) ?? pages[0])?.id ?? '';
}
