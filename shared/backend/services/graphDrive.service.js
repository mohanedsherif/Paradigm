import { getMicrosoftStorageConfig } from '../config/env.js';
import { getGraphAccessToken, graphRequest, toDriveItemSummary } from './microsoftGraph.service.js';

function encodePath(value = '') {
  return String(value)
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function itemPath(driveId, itemId) {
  return `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}`;
}

export async function resolveSite({ fetchImpl } = {}) {
  const config = getMicrosoftStorageConfig();
  if (config.siteId) {
    return graphRequest(`/sites/${encodeURIComponent(config.siteId)}`, { fetchImpl });
  }
  if (!config.siteHostname || !config.sitePath) {
    const error = new Error('Configure MICROSOFT_SITE_ID or MICROSOFT_SITE_HOSTNAME with MICROSOFT_SITE_PATH.');
    error.code = 'STORAGE_SITE_NOT_FOUND';
    error.status = 500;
    throw error;
  }
  return graphRequest(`/sites/${encodeURIComponent(config.siteHostname)}:${config.sitePath}`, { fetchImpl });
}

export async function listSiteDrives(siteId, { fetchImpl } = {}) {
  const payload = await graphRequest(`/sites/${encodeURIComponent(siteId)}/drives`, { fetchImpl });
  return Array.isArray(payload?.value) ? payload.value : [];
}

export async function resolveDrive({ fetchImpl } = {}) {
  const config = getMicrosoftStorageConfig();

  // When a drive id is configured, target it directly (e.g. a user's OneDrive)
  // without requiring a SharePoint site. Only resolve a site if one is configured.
  if (config.driveId) {
    const drive = await graphRequest(`/drives/${encodeURIComponent(config.driveId)}`, { fetchImpl });
    const site = (config.siteId || (config.siteHostname && config.sitePath)) ? await resolveSite({ fetchImpl }) : null;
    return { site, drive };
  }

  const site = await resolveSite({ fetchImpl });
  const drives = await listSiteDrives(site.id, { fetchImpl });
  if (!config.libraryName) {
    const error = new Error('MICROSOFT_LIBRARY_NAME is required when MICROSOFT_DRIVE_ID is not configured. Refusing to select the first drive silently.');
    error.code = 'STORAGE_DRIVE_NOT_FOUND';
    error.status = 500;
    throw error;
  }

  const drive = drives.find((item) => item.name === config.libraryName);
  if (!drive) {
    const error = new Error(`Document library "${config.libraryName}" was not found on the configured site.`);
    error.code = 'STORAGE_DRIVE_NOT_FOUND';
    error.status = 404;
    throw error;
  }

  return { site, drive };
}

export async function getDriveRoot(driveId, { fetchImpl } = {}) {
  return graphRequest(`/drives/${encodeURIComponent(driveId)}/root`, { fetchImpl });
}

export async function getItemById(driveId, itemId, { fetchImpl } = {}) {
  return graphRequest(itemPath(driveId, itemId), { fetchImpl });
}

// Creates (or reuses, per Graph's own createLink semantics) a persistent
// "anyone with the link" view link, unlike getTemporaryDownloadReference's
// short-lived pre-authenticated URL. Intended for links a staff member hands
// to someone outside the organization.
export async function createAnonymousViewLink(driveId, itemId, { fetchImpl } = {}) {
  const payload = await graphRequest(`${itemPath(driveId, itemId)}/createLink`, {
    fetchImpl,
    method: 'POST',
    body: JSON.stringify({ type: 'view', scope: 'anonymous' })
  });
  return payload?.link?.webUrl || '';
}

export async function getItemByPath(driveId, drivePath, { fetchImpl } = {}) {
  const encoded = encodePath(drivePath);
  return graphRequest(`/drives/${encodeURIComponent(driveId)}/root:/${encoded}`, { fetchImpl });
}

export async function listChildren(driveId, parentItemId, { fetchImpl } = {}) {
  const payload = await graphRequest(`${itemPath(driveId, parentItemId)}/children`, { fetchImpl });
  return Array.isArray(payload?.value) ? payload.value.map(toDriveItemSummary) : [];
}

export async function findChildByName(driveId, parentItemId, name, { fetchImpl } = {}) {
  const children = await listChildren(driveId, parentItemId, { fetchImpl });
  return children.find((item) => item.name === name) || null;
}

export async function createFolder(driveId, parentItemId, name, { fetchImpl, conflictBehavior = 'fail' } = {}) {
  const payload = await graphRequest(`${itemPath(driveId, parentItemId)}/children`, {
    fetchImpl,
    method: 'POST',
    body: JSON.stringify({
      name,
      folder: {},
      '@microsoft.graph.conflictBehavior': conflictBehavior
    })
  });
  return toDriveItemSummary(payload);
}

export async function ensureFolder(driveId, parentItemId, name, options = {}) {
  if (options.dryRun) {
    return {
      id: `dry-run:${parentItemId}/${name}`,
      name,
      parentReference: { driveId, id: parentItemId },
      folder: {},
      dryRun: true,
      action: 'would_ensure_folder'
    };
  }

  const existing = await findChildByName(driveId, parentItemId, name, options);
  if (existing?.folder) return { ...existing, action: 'existing' };

  try {
    return { ...(await createFolder(driveId, parentItemId, name, options)), action: 'created' };
  } catch (error) {
    if ([409, 412].includes(Number(error.status))) {
      const raced = await findChildByName(driveId, parentItemId, name, options);
      if (raced?.folder) return { ...raced, action: 'existing_after_conflict' };
    }
    error.code = error.code || 'STORAGE_FOLDER_CREATE_FAILED';
    throw error;
  }
}

export async function ensureFolderTree(driveId, rootItemId, folderNames, options = {}) {
  const ensured = [];
  let parentId = rootItemId;

  for (const name of folderNames) {
    const folder = await ensureFolder(driveId, parentId, name, options);
    ensured.push(folder);
    parentId = folder.id;
  }

  return ensured;
}

export async function createUploadSession(driveId, parentItemId, fileName, { conflictBehavior = 'rename', fetchImpl } = {}) {
  const encodedName = encodeURIComponent(fileName);
  const payload = await graphRequest(`${itemPath(driveId, parentItemId)}:/${encodedName}:/createUploadSession`, {
    fetchImpl,
    method: 'POST',
    body: JSON.stringify({
      item: {
        '@microsoft.graph.conflictBehavior': conflictBehavior,
        name: fileName
      }
    })
  });

  return {
    uploadUrl: payload.uploadUrl,
    expirationDateTime: payload.expirationDateTime,
    nextExpectedRanges: payload.nextExpectedRanges || []
  };
}

export async function simpleUpload(driveId, parentItemId, fileName, body, { contentType, conflictBehavior = 'fail', fetchImpl } = {}) {
  const encodedName = encodeURIComponent(fileName);
  return graphRequest(`${itemPath(driveId, parentItemId)}:/${encodedName}:/content?@microsoft.graph.conflictBehavior=${encodeURIComponent(conflictBehavior)}`, {
    fetchImpl,
    method: 'PUT',
    headers: { 'Content-Type': contentType || 'application/octet-stream' },
    body
  });
}

export async function getTemporaryDownloadReference(driveId, itemId, { fetchImpl } = {}) {
  // Graph's pre-authenticated download URL is an instance annotation. For
  // DriveItem requests Graph exposes that annotation with the `select` form;
  // using OData's `$select` here can return a successful item response while
  // silently omitting the annotation.
  const item = await graphRequest(`${itemPath(driveId, itemId)}?select=id,name,@microsoft.graph.downloadUrl`, { fetchImpl });
  return item?.['@microsoft.graph.downloadUrl'] || null;
}

export async function getItemContentBuffer(driveId, itemId, { fetchImpl = fetch } = {}) {
  const config = getMicrosoftStorageConfig();
  const baseUrl = config.graphBaseUrl.replace(/\/+$/, '');
  const accessToken = await getGraphAccessToken({ fetchImpl });
  const response = await fetchImpl(`${baseUrl}${itemPath(driveId, itemId)}/content`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    const message = await response.text().catch(() => `Graph returned ${response.status}`);
    const error = new Error(`Unable to download OneDrive item content: ${message}`);
    error.status = response.status >= 500 ? 502 : response.status;
    error.code = response.status === 404 ? 'STORAGE_ITEM_NOT_FOUND' : 'STORAGE_DOWNLOAD_FAILED';
    throw error;
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function getThumbnailSets(driveId, itemId, { fetchImpl } = {}) {
  const payload = await graphRequest(`${itemPath(driveId, itemId)}/thumbnails`, { fetchImpl });
  return Array.isArray(payload?.value) ? payload.value : [];
}

export async function inspectStorage({ fetchImpl, dryRun = false } = {}) {
  const { site, drive } = await resolveDrive({ fetchImpl });
  const root = await getDriveRoot(drive.id, { fetchImpl });
  const config = getMicrosoftStorageConfig();
  const targetRoot = await ensureFolder(drive.id, root.id, config.rootFolderName, { fetchImpl, dryRun });

  return {
    site: site ? { id: site.id, name: site.name, webUrl: site.webUrl } : null,
    drive: {
      id: drive.id,
      name: drive.name,
      driveType: drive.driveType,
      webUrl: drive.webUrl,
      owner: drive.owner || null,
      quota: drive.quota || null
    },
    rootItem: toDriveItemSummary(root),
    targetRoot: toDriveItemSummary(targetRoot),
    permissionTest: dryRun ? 'dry_run_not_written' : 'write_root_verified'
  };
}
