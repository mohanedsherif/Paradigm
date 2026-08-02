# Operations

Commands:

```bash
npm run storage:validate
npm run storage:inspect
npm run storage:bootstrap -- --dry-run
npm run storage:bootstrap -- --apply
npm run storage:test-connection
npm run storage:sync
npm run storage:sync:status
npm run storage:reconcile
npm run test:storage
RUN_MICROSOFT_GRAPH_INTEGRATION_TESTS=true npm run test:storage:integration
npm run test:storage:graph-lifecycle
```

Commands that contact Microsoft Graph require real Microsoft configuration. `bootstrap --apply` writes only the configured root folder; event trees are provisioned by explicit event provisioning or upload-request creation.

`test:storage:graph-lifecycle` is destructive by design. Prefer a dedicated
`MICROSOFT_TEST_DRIVE_ID`. If none is configured, it creates a uniquely named
folder at the configured drive root, performs upload/resume/move/thumbnail/
download/delete checks only beneath that folder, and deletes the folder in a
`finally` block.
