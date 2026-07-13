import test from 'node:test';

test('Microsoft Graph integration tests are opt-in', { skip: process.env.RUN_MICROSOFT_GRAPH_INTEGRATION_TESTS !== 'true' }, async () => {
  const { inspectStorage } = await import('../services/graphDrive.service.js');
  await inspectStorage({ dryRun: true });
});
