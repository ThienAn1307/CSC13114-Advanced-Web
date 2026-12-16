export type Role = 'admin' | 'ta' | 'student';
export type Session = { token: string; role: Role; email: string };
const storageKey = 'leetkob.session.v1';

export function storedSession(): { session: Session; classId: string } | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const { session, classId } = JSON.parse(raw) as {
      session?: Partial<Session>;
      classId?: unknown;
    };
    if (
      !session ||
      typeof session.token !== 'string' ||
      typeof session.email !== 'string' ||
      (session.role !== 'admin' && session.role !== 'ta' && session.role !== 'student')
    )
      return null;
    return {
      session: { token: session.token, email: session.email, role: session.role },
      classId: typeof classId === 'string' ? classId : '',
    };
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null, classId: string) {
  try {
    if (session) window.sessionStorage.setItem(storageKey, JSON.stringify({ session, classId }));
    else window.sessionStorage.removeItem(storageKey);
  } catch {
    // Private or storage-restricted browsers still work for the mounted page.
  }
}

const unauthorizedListeners = new Set<(token: string) => void>();
export function observeUnauthorized(listener: (token: string) => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}
export function notifyUnauthorized(token: string) {
  for (const listener of unauthorizedListeners) listener(token);
}
