import { listRows } from './localDatabase.service.js';
import { getOneDriveConnection } from './oneDrive.service.js';

function getFolderChildren(folders, parentId) {
  return folders.filter((folder) => folder.parentId === parentId);
}

function countAssets(folders, assets, folderId) {
  const childFolders = getFolderChildren(folders, folderId);
  const ownAssets = assets.filter((asset) => asset.folderId === folderId).length;
  return ownAssets + childFolders.reduce((sum, child) => sum + countAssets(folders, assets, child.id), 0);
}

function buildFolderTree(folders, assets, parentId = null) {
  return getFolderChildren(folders, parentId)
    .map((folder) => ({
      ...folder,
      assetCount: countAssets(folders, assets, folder.id),
      children: buildFolderTree(folders, assets, folder.id)
    }))
    .filter((folder) => folder.assetCount > 0 || folder.children.length > 0 || folder.kind === 'root');
}

function joinAssetTags(assets, tags) {
  const tagsByAssetId = new Map();

  for (const tag of tags) {
    const assetTags = tagsByAssetId.get(tag.assetId) || [];
    assetTags.push(tag.label);
    tagsByAssetId.set(tag.assetId, assetTags);
  }

  return assets.map((asset) => ({
    ...asset,
    tags: tagsByAssetId.get(asset.id) || []
  }));
}

export function getMediaWorkspace(assetFilter = null) {
  const folders = listRows('folders').data;
  const allAssets = joinAssetTags(listRows('assets').data, listRows('tags').data);
  const assets = typeof assetFilter === 'function' ? allAssets.filter(assetFilter) : allAssets;
  const syncJobs = listRows('sync_jobs', {
    order: { column: 'startedAt', ascending: false }
  }).data;

  const readyAssets = assets.filter((asset) => asset.status === 'Ready').length;
  const needsReview = assets.filter((asset) => asset.status !== 'Ready').length;
  const featured = assets.filter((asset) => asset.featured).length;

  return {
    summary: [
      { label: 'Assets', value: String(assets.length), note: 'Across folders and projects' },
      { label: 'Ready', value: String(readyAssets), note: 'Can be published to the gallery' },
      { label: 'Review', value: String(needsReview), note: 'Need tags, category, or approval' },
      { label: 'Featured', value: String(featured), note: 'Pinned for homepage and campaigns' }
    ],
    filters: {
      categories: [...new Set(assets.map((asset) => asset.category))],
      photographers: [...new Set(assets.map((asset) => asset.photographer))]
    },
    integrations: {
      oneDrive: getOneDriveConnection()
    },
    folders: buildFolderTree(folders, assets),
    assets,
    activity: syncJobs.map((job) => ({
      id: job.id,
      title: job.title,
      detail: job.detail,
      tone: job.tone || (job.status === 'completed' ? 'green' : job.status === 'pending' ? 'amber' : 'blue')
    }))
  };
}
