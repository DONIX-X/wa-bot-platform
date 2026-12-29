# Deployment Architecture

## Layout

```text
<project>/deployment/bot-source/     immutable reviewed source, dependencies installed once
<project>/.../wa-bot-runtime/dependencies/ external writable node_modules
<project>/manager-server/instances/  per-owner runtime directories
  inst_<id>/
    session/
    data/
    temp/
    tmp/
    baileys_store.json
```

The production `temp/DonixBot-MD-deploy/` directory is never used.

Managed instances start the immutable source with `script: <bot-source>/index.js` and a unique `cwd`.
Companion sessions are disabled by default.

## Review and updates

1. Make changes only in `dev/DonixBot-MD/`.
2. Run compatibility and manager tests.
3. Review the diff and dependency impact.
4. Copy reviewed source into `deployment/bot-source/` with a versioned checksum.
5. Stop deployments only through explicit Phase 2.7 controls.
6. Restart instances only after resource admission and source verification.

Do not copy, move or access production session credentials.
