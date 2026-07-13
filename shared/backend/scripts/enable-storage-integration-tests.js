// Cross-platform replacement for shell-specific `NAME=value command` syntax.
// Loaded before Node's test runner imports the integration test module.
process.env.RUN_MICROSOFT_GRAPH_INTEGRATION_TESTS = 'true';
