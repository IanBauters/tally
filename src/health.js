'use strict';
// Used by the container and the install script to see if Tally answers.
fetch(`http://127.0.0.1:${process.env.PORT || 8080}/api/health`, { signal: AbortSignal.timeout(4000) })
  .then(async r => { console.log(await r.text()); process.exit(r.ok ? 0 : 1); }, () => process.exit(1));
