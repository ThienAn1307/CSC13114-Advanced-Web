import manifest from '../package.json' with { type: 'json' };

/** The release of the web app. Which commit is deployed is answered by GET /v1/version alone. */
export function VersionFooter() {
  return (
    <footer className="version">
      <strong>LeeTKOB</strong> v{manifest.version}
    </footer>
  );
}
