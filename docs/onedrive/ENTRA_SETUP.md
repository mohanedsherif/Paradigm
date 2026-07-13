# Entra Setup

1. Create or use an existing Microsoft Entra app registration.
2. Record the tenant ID as `MICROSOFT_TENANT_ID`.
3. Record the application/client ID as `MICROSOFT_CLIENT_ID`.
4. For local development, create a client secret and set `MICROSOFT_CLIENT_SECRET`.
5. For production, prefer certificate credentials or managed identity where the host supports it.
6. Add Microsoft Graph application permission `Sites.Selected`.
7. Grant admin consent.
8. Assign the app write permission to only the target Paradigm SharePoint site.
9. Resolve the site ID or configure `MICROSOFT_SITE_HOSTNAME` and `MICROSOFT_SITE_PATH`.
10. Resolve the document-library drive ID or configure `MICROSOFT_LIBRARY_NAME`.
11. Run `npm run storage:validate`.
12. Run `npm run storage:inspect`.
13. Run `npm run storage:bootstrap -- --dry-run`.
14. Run integration tests only against a dedicated test folder.
15. Run `npm run storage:bootstrap -- --apply` only after reviewing the dry-run output.

If the "Grant admin consent" button is unavailable, common causes are: the signed-in account is not a tenant administrator, the permission was not added correctly, tenant policy restrictions, app ownership without tenant admin rights, or an enabled admin-consent workflow. Do not bypass organizational policy.

Broad `Sites.ReadWrite.All` may be used temporarily in development only when explicitly approved. It is not the preferred production permission.
