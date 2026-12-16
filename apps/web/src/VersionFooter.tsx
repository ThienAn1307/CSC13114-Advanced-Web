import { useEffect, useState } from 'react';
import { request } from './api.js';

/** The commit the API runs (docs/contract/get-version.md): 7 characters, the full hash on hover. */
export function VersionFooter() {
  const [commit, setCommit] = useState('');

  useEffect(() => {
    let active = true;
    request<{ commit?: unknown }>('/v1/version')
      .then((version) => {
        if (active && typeof version.commit === 'string') setCommit(version.commit);
      })
      // The footer is information only: when the API cannot say, the page shows no version
      // rather than an error, and nothing else on it depends on this request.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  return (
    <footer className="version" title={commit || undefined}>
      {commit && `Version ${commit === 'unknown' ? commit : commit.slice(0, 7)}`}
    </footer>
  );
}
