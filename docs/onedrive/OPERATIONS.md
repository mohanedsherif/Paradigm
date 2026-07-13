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
```

Commands that contact Microsoft Graph require real Microsoft configuration. `bootstrap --apply` writes only the configured root folder; event trees are provisioned by explicit event provisioning or upload-request creation.
