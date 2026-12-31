import { useEffect } from 'react';
import type { RefObject } from 'react';

/** Pages are hidden, not removed, so a dialog left open would go on blocking the next page. */
export function useCloseOnLeave(dialog: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const close = () => {
      if (dialog.current?.open) dialog.current.close();
    };
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, [dialog]);
}
