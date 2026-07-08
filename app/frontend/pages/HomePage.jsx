import { useEffect, useState } from 'react';
import {
  createAsset,
  createFolder,
  disconnectOneDrive,
  getOneDriveAuthorizeUrl,
  updateAsset,
  updateAssetTags,
  updateFolder
} from '@shared/services/api.js';
import { StatusBadge } from '@shared/components/StatusBadge.jsx';
import { useBackendStatus } from '@shared/hooks/useBackendStatus.js';
import { useMediaWorkspace } from '@shared/hooks/useMediaWorkspace.js';

const assetStatusOptions = ['Ready', 'Needs Tags', 'Review'];
const folderKindOptions = ['section', 'photographer', 'year', 'event', 'stage', 'project'];
const sortOptions = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'title', label: 'Title A-Z' },
  { value: 'project', label: 'Project A-Z' }
];
const accentOptions = [
  'linear-gradient(135deg, #020617 0%, #1E1B4B 58%, #00E5A3 100%)',
  'linear-gradient(135deg, #0B0F19 0%, #172554 52%, #38BDF8 100%)',
  'linear-gradient(135deg, #111827 0%, #134E4A 46%, #00E5A3 100%)',
  'linear-gradient(135deg, #0F172A 0%, #312E81 48%, #94A3B8 100%)',
  'linear-gradient(135deg, #030712 0%, #1E293B 42%, #22D3EE 100%)'
];

function flattenFolders(nodes, parentTrail = []) {
  return nodes.flatMap((node) => {
    const trail = [...parentTrail, { id: node.id, name: node.name }];
    return [{ ...node, trail }, ...flattenFolders(node.children || [], trail)];
  });
}

function collectFolderIds(folder, folderIds = []) {
  folderIds.push(folder.id);

  for (const child of folder.children || []) {
    collectFolderIds(child, folderIds);
  }

  return folderIds;
}

function toAssetForm(asset) {
  if (!asset) {
    return {
      title: '',
      category: '',
      project: '',
      photographer: '',
      shootDate: '',
      status: 'Review',
      folderId: 'all',
      featured: false,
      description: '',
      tags: ''
    };
  }

  return {
    title: asset.title || '',
    category: asset.category || '',
    project: asset.project || '',
    photographer: asset.photographer || '',
    shootDate: asset.shootDate || '',
    status: asset.status || 'Review',
    folderId: asset.folderId || 'all',
    featured: Boolean(asset.featured),
    description: asset.description || '',
    tags: (asset.tags || []).join(', ')
  };
}

function createDefaultAssetForm(folderId = 'all') {
  return {
    name: '',
    title: '',
    category: '',
    project: '',
    photographer: '',
    shootDate: '',
    status: 'Review',
    folderId,
    featured: false,
    description: '',
    sizeLabel: '0 MB',
    orientation: 'Landscape',
    accent: accentOptions[0],
    tags: ''
  };
}

function toFolderEditForm(folder) {
  if (!folder) {
    return { name: '', kind: 'stage', parentId: 'none' };
  }

  return {
    name: folder.name || '',
    kind: folder.kind || 'stage',
    parentId: folder.parentId ?? 'none'
  };
}

function getStatusTone(status) {
  return `status-pill--${status.toLowerCase().replaceAll(' ', '-')}`;
}

function formatFolderLabel(folder) {
  return folder.trail.map((item) => item.name).join(' / ');
}

function FolderBranch({ node, activeFolderId, onSelect, depth = 0 }) {
  const isActive = node.id === activeFolderId;

  return (
    <li>
      <button
        className={`folder-row ${isActive ? 'active' : ''}`}
        type="button"
        style={{ '--depth': depth }}
        onClick={() => onSelect(node.id)}
      >
        <span className="folder-row__rail" />
        <span className={`folder-kind folder-kind--${node.kind}`}>{node.kind.slice(0, 1)}</span>
        <span className="folder-row__name">{node.name}</span>
        <span className="folder-row__count">{node.assetCount}</span>
      </button>

      {node.children?.length ? (
        <ul className="folder-branch">
          {node.children.map((child) => (
            <FolderBranch
              key={child.id}
              node={child}
              activeFolderId={activeFolderId}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function TagPreview({ value }) {
  const tags = value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

  if (!tags.length) {
    return <p className="subtle-copy">Tags will appear here as compact pills after you add them.</p>;
  }

  return (
    <div className="tag-list">
      {tags.map((tag) => (
        <span key={tag} className="tag">
          {tag}
        </span>
      ))}
    </div>
  );
}

function AssetCard({ asset, isActive, onSelect, bulkMode, isSelected, onToggleSelect, onQuickStatus, onQuickFeature }) {
  return (
    <article className={`asset-card ${isActive ? 'active' : ''}`}>
      <div className="asset-card__preview" style={{ background: asset.accent }}>
        {bulkMode ? (
          <button
            className={`asset-card__check ${isSelected ? 'checked' : ''}`}
            type="button"
            aria-pressed={isSelected}
            aria-label={isSelected ? `Deselect ${asset.title}` : `Select ${asset.title}`}
            onClick={(event) => {
              event.stopPropagation();
              onToggleSelect(asset.id);
            }}
          >
            {isSelected ? '✓' : ''}
          </button>
        ) : null}
        <span className="asset-card__project">{asset.project}</span>
        <div className="asset-card__overlay">
          <span className="badge">{asset.category}</span>
          <span className={`status-pill ${getStatusTone(asset.status)}`}>{asset.status}</span>
        </div>
      </div>
      <div className="asset-card__body">
        <button
          className="asset-card__main"
          type="button"
          aria-pressed={isActive}
          onClick={() => onSelect(asset.id)}
        >
          <div className="asset-card__heading">
            <strong>{asset.title}</strong>
            <span>{asset.sizeLabel}</span>
          </div>
          <p>{asset.description}</p>
        </button>
        <div className="asset-card__footer">
          <div className="asset-card__meta">
            <span>{asset.photographer}</span>
            <span>{asset.shootDate}</span>
          </div>
          <div className="asset-card__actions">
            {asset.featured ? <span className="mini-flag">Featured</span> : null}
            <button
              className="chip-action"
              type="button"
              onClick={(event) => {
                onQuickStatus(asset.id, asset.status === 'Ready' ? 'Review' : 'Ready');
              }}
            >
              {asset.status === 'Ready' ? 'Send to review' : 'Mark ready'}
            </button>
            <button
              className="chip-action"
              type="button"
              onClick={(event) => {
                onQuickFeature(asset.id, !asset.featured);
              }}
            >
              {asset.featured ? 'Unfeature' : 'Feature'}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function AssetTable({
  assets,
  selectedAssetId,
  onSelect,
  bulkMode,
  selectedAssetIds,
  onToggleSelect
}) {
  return (
    <div className="table-card">
      <table className="asset-table">
        <thead>
          <tr>
            {bulkMode ? <th>Select</th> : null}
            <th>Name</th>
            <th>Project</th>
            <th>Category</th>
            <th>Photographer</th>
            <th>Status</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {assets.map((asset) => (
            <tr
              key={asset.id}
              className={selectedAssetId === asset.id ? 'active' : ''}
              onClick={() => onSelect(asset.id)}
            >
              {bulkMode ? (
                <td data-label="Select" onClick={(event) => event.stopPropagation()}>
                  <button
                    className={`table-check ${selectedAssetIds.includes(asset.id) ? 'checked' : ''}`}
                    type="button"
                    onClick={() => onToggleSelect(asset.id)}
                  >
                    {selectedAssetIds.includes(asset.id) ? '✓' : ''}
                  </button>
                </td>
              ) : null}
              <td data-label="Name">{asset.title}</td>
              <td data-label="Project">{asset.project}</td>
              <td data-label="Category">{asset.category}</td>
              <td data-label="Photographer">{asset.photographer}</td>
              <td data-label="Status">
                <span className={`status-pill ${getStatusTone(asset.status)}`}>{asset.status}</span>
              </td>
              <td data-label="Date">{asset.shootDate}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SummaryCard({ label, value, note }) {
  return (
    <article className="summary-card">
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{note}</p>
    </article>
  );
}

function QueueCard({ asset, label, tone, onSelect }) {
  return (
    <article className={`queue-card queue-card--${tone}`}>
      <div className="queue-card__swatch" style={{ background: asset.accent }} />
      <div className="queue-card__body">
        <div className="queue-card__header">
          <div>
            <strong>{asset.title}</strong>
            <p>{asset.project}</p>
          </div>
          <span className={`status-pill ${getStatusTone(asset.status)}`}>{asset.status}</span>
        </div>
        <p className="queue-card__copy">{asset.description}</p>
        <div className="queue-card__footer">
          <span className="queue-label">{label}</span>
          <button className="text-button" type="button" onClick={() => onSelect(asset.id)}>
            Open asset
          </button>
        </div>
      </div>
    </article>
  );
}

function ActivityItem({ item }) {
  return (
    <li className="activity-item">
      <span className={`activity-dot activity-dot--${item.tone || 'blue'}`} />
      <div>
        <strong>{item.title}</strong>
        <p>{item.detail}</p>
      </div>
    </li>
  );
}

export function HomePage({ currentUser, onLogout }) {
  const { status, message } = useBackendStatus();
  const { workspace, loading, error, setError, refreshWorkspace } = useMediaWorkspace();
  const [activeFolderId, setActiveFolderId] = useState('all');
  const [viewMode, setViewMode] = useState('gallery');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [activePhotographer, setActivePhotographer] = useState('All');
  const [sortMode, setSortMode] = useState('newest');
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedAssetIds, setSelectedAssetIds] = useState([]);
  const [selectedAssetId, setSelectedAssetId] = useState('asset-001');
  const [assetForm, setAssetForm] = useState(toAssetForm(null));
  const [newAssetForm, setNewAssetForm] = useState(createDefaultAssetForm('all'));
  const [folderForm, setFolderForm] = useState({ name: '', kind: 'stage', parentId: 'all' });
  const [folderEditForm, setFolderEditForm] = useState(toFolderEditForm(null));
  const [isSavingAsset, setIsSavingAsset] = useState(false);
  const [isCreatingAsset, setIsCreatingAsset] = useState(false);
  const [isSavingFolder, setIsSavingFolder] = useState(false);
  const [isUpdatingFolder, setIsUpdatingFolder] = useState(false);
  const [isConnectingOneDrive, setIsConnectingOneDrive] = useState(false);
  const [isDisconnectingOneDrive, setIsDisconnectingOneDrive] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const oneDriveConnection = workspace.integrations?.oneDrive || { connected: false, provider: 'OneDrive' };

  const flatFolders = flattenFolders(workspace.folders || []);
  const activeFolder = flatFolders.find((folder) => folder.id === activeFolderId) || flatFolders[0];
  const selectedFolderIds = activeFolder ? collectFolderIds(activeFolder, []) : [];

  const visibleAssets = (workspace.assets || []).filter((asset) => {
    const inFolder = activeFolderId === 'all' || selectedFolderIds.includes(asset.folderId);
    const inCategory = activeCategory === 'All' || asset.category === activeCategory;
    const inPhotographer = activePhotographer === 'All' || asset.photographer === activePhotographer;
    const searchable = [
      asset.title,
      asset.name,
      asset.project,
      asset.photographer,
      asset.category,
      ...(asset.tags || [])
    ]
      .join(' ')
      .toLowerCase();

    const matchesSearch = searchTerm.trim() === '' || searchable.includes(searchTerm.trim().toLowerCase());
    return inFolder && inCategory && inPhotographer && matchesSearch;
  });
  const sortedVisibleAssets = [...visibleAssets].sort((left, right) => {
    if (sortMode === 'oldest') return left.shootDate.localeCompare(right.shootDate);
    if (sortMode === 'title') return left.title.localeCompare(right.title);
    if (sortMode === 'project') return left.project.localeCompare(right.project);
    return right.shootDate.localeCompare(left.shootDate);
  });

  const selectedAsset = sortedVisibleAssets.find((asset) => asset.id === selectedAssetId)
    || workspace.assets?.find((asset) => asset.id === selectedAssetId)
    || sortedVisibleAssets[0]
    || null;
  const categories = ['All', ...(workspace.filters?.categories || [])];
  const photographers = ['All', ...(workspace.filters?.photographers || [])];
  const breadcrumb = activeFolder?.trail || [{ id: 'all', name: 'All Media' }];
  const parentFolderOptions = [
    { id: 'none', label: 'No parent' },
    ...flatFolders
      .filter((folder) => folder.id !== activeFolder?.id)
      .map((folder) => ({
        id: folder.id,
        label: formatFolderLabel(folder)
      }))
  ];
  const featuredCount = sortedVisibleAssets.filter((asset) => asset.featured).length;
  const readyCount = sortedVisibleAssets.filter((asset) => asset.status === 'Ready').length;
  const reviewAssets = sortedVisibleAssets.filter((asset) => asset.status !== 'Ready');
  const featuredAssets = sortedVisibleAssets.filter((asset) => asset.featured);

  useEffect(() => {
    if (selectedAsset) {
      setSelectedAssetId(selectedAsset.id);
      setAssetForm(toAssetForm(selectedAsset));
    }
  }, [selectedAsset?.id]);

  useEffect(() => {
    setFolderEditForm(toFolderEditForm(activeFolder));
    setFolderForm((current) => ({ ...current, parentId: activeFolder?.id || 'all' }));
    setNewAssetForm((current) => ({
      ...current,
      folderId: activeFolder?.id || 'all'
    }));
  }, [activeFolder?.id]);

  useEffect(() => {
    setSelectedAssetIds((current) => current.filter((assetId) => sortedVisibleAssets.some((asset) => asset.id === assetId)));
  }, [sortedVisibleAssets]);

  useEffect(() => {
    if (!bulkMode) {
      setSelectedAssetIds([]);
    }
  }, [bulkMode]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const oneDriveStatus = url.searchParams.get('onedrive');
    const oneDriveMessage = url.searchParams.get('message');

    if (!oneDriveStatus) {
      return;
    }

    if (oneDriveStatus === 'connected') {
      setSaveMessage('OneDrive connected successfully.');
      refreshWorkspace().catch(() => {});
    } else {
      setError(oneDriveMessage || 'OneDrive connection failed. Please try again.');
    }

    url.searchParams.delete('onedrive');
    url.searchParams.delete('message');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }, [refreshWorkspace, setError]);

  async function handleConnectOneDrive() {
    setIsConnectingOneDrive(true);
    setSaveMessage('');
    setError('');

    try {
      const response = await getOneDriveAuthorizeUrl();
      window.location.assign(response.data.authorizeUrl);
    } catch (requestError) {
      setError(requestError.message);
      setIsConnectingOneDrive(false);
    }
  }

  async function handleDisconnectOneDrive() {
    setIsDisconnectingOneDrive(true);
    setSaveMessage('');
    setError('');

    try {
      await disconnectOneDrive();
      await refreshWorkspace();
      setSaveMessage('OneDrive disconnected.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsDisconnectingOneDrive(false);
    }
  }

  async function handleAssetSave(event) {
    event.preventDefault();
    if (!selectedAsset) return;

    setIsSavingAsset(true);
    setSaveMessage('');
    setError('');

    try {
      const payload = {
        title: assetForm.title,
        category: assetForm.category,
        project: assetForm.project,
        photographer: assetForm.photographer,
        shootDate: assetForm.shootDate,
        status: assetForm.status,
        folderId: assetForm.folderId,
        featured: assetForm.featured,
        description: assetForm.description
      };

      const tags = assetForm.tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);

      await Promise.all([
        updateAsset(selectedAsset.id, payload),
        updateAssetTags(selectedAsset.id, tags)
      ]);

      await refreshWorkspace();
      setSaveMessage('Asset details saved.');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setIsSavingAsset(false);
    }
  }

  async function handleAssetCreate(event) {
    event.preventDefault();
    setIsCreatingAsset(true);
    setSaveMessage('');
    setError('');

    try {
      const createdResponse = await createAsset({
        folderId: newAssetForm.folderId,
        name: newAssetForm.name,
        title: newAssetForm.title,
        category: newAssetForm.category,
        project: newAssetForm.project,
        photographer: newAssetForm.photographer,
        shootDate: newAssetForm.shootDate,
        status: newAssetForm.status,
        featured: newAssetForm.featured,
        sizeLabel: newAssetForm.sizeLabel,
        orientation: newAssetForm.orientation,
        description: newAssetForm.description,
        accent: newAssetForm.accent
      });

      const createdAssetId = createdResponse?.data?.id;
      const tags = newAssetForm.tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);

      if (createdAssetId) {
        await updateAssetTags(createdAssetId, tags);
      }

      await refreshWorkspace();
      if (createdAssetId) {
        setSelectedAssetId(createdAssetId);
      }
      setNewAssetForm(createDefaultAssetForm(activeFolder?.id || 'all'));
      setSaveMessage('Asset created.');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setIsCreatingAsset(false);
    }
  }

  async function handleFolderCreate(event) {
    event.preventDefault();
    setIsSavingFolder(true);
    setSaveMessage('');
    setError('');

    try {
      const response = await createFolder({
        name: folderForm.name,
        kind: folderForm.kind,
        parentId: folderForm.parentId === 'none' ? null : folderForm.parentId
      });

      await refreshWorkspace();
      setFolderForm((current) => ({ ...current, name: '' }));
      if (response?.data?.id) {
        setActiveFolderId(response.data.id);
      }
      setSaveMessage('Folder created.');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setIsSavingFolder(false);
    }
  }

  async function handleFolderUpdate(event) {
    event.preventDefault();
    if (!activeFolder) return;

    setIsUpdatingFolder(true);
    setSaveMessage('');
    setError('');

    try {
      await updateFolder(activeFolder.id, {
        name: folderEditForm.name,
        kind: folderEditForm.kind,
        parentId: folderEditForm.parentId === 'none' ? null : folderEditForm.parentId
      });

      await refreshWorkspace();
      setSaveMessage('Folder updated.');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setIsUpdatingFolder(false);
    }
  }

  function toggleAssetSelection(assetId) {
    setSelectedAssetIds((current) => (
      current.includes(assetId)
        ? current.filter((id) => id !== assetId)
        : [...current, assetId]
    ));
  }

  async function handleQuickAssetUpdate(assetId, changes, successMessage) {
    setSaveMessage('');
    setError('');

    try {
      await updateAsset(assetId, changes);
      await refreshWorkspace();
      setSaveMessage(successMessage);
    } catch (updateError) {
      setError(updateError.message);
    }
  }

  async function handleBulkUpdate(changes, successMessage) {
    if (!selectedAssetIds.length) return;

    setSaveMessage('');
    setError('');

    try {
      await Promise.all(selectedAssetIds.map((assetId) => updateAsset(assetId, changes)));
      await refreshWorkspace();
      setSaveMessage(successMessage);
      setSelectedAssetIds([]);
      setBulkMode(false);
    } catch (updateError) {
      setError(updateError.message);
    }
  }

  return (
    <div className="workspace-shell">
      <aside className="sidebar" aria-label="Paradigm navigation">
        <nav className="sidebar-nav">
          <p>Workspace</p>
          <a className="active" href="#library">
            <span>MG</span>
            Media Gallery
          </a>
          <a href="#review">
            <span>RQ</span>
            Review Queue
          </a>
          <a href="#featured">
            <span>FP</span>
            Featured Picks
          </a>
        </nav>

        {activeFolder ? (
          <section className="sidebar-card sidebar-card--form">
            <div className="section-intro">
              <p className="eyebrow">Folder Tools</p>
              <h2>Rename or move</h2>
            </div>

            <form className="stack-form" onSubmit={handleFolderUpdate}>
              <label className="field">
                <span>Folder name</span>
                <input
                  type="text"
                  value={folderEditForm.name}
                  onChange={(event) => setFolderEditForm((current) => ({ ...current, name: event.target.value }))}
                  required
                />
              </label>

              <label className="field">
                <span>Type</span>
                <select
                  value={folderEditForm.kind}
                  onChange={(event) => setFolderEditForm((current) => ({ ...current, kind: event.target.value }))}
                >
                  {folderKindOptions.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Move under</span>
                <select
                  value={folderEditForm.parentId}
                  onChange={(event) => setFolderEditForm((current) => ({ ...current, parentId: event.target.value }))}
                >
                  {parentFolderOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <button className="secondary-button" type="submit" disabled={isUpdatingFolder}>
                {isUpdatingFolder ? 'Saving...' : 'Save folder'}
              </button>
            </form>
          </section>
        ) : null}

        <section className="sidebar-card sidebar-card--form">
          <div className="section-intro">
            <p className="eyebrow">New Folder</p>
            <h2>Create destination</h2>
          </div>

          <form className="stack-form" onSubmit={handleFolderCreate}>
            <label className="field">
              <span>Name</span>
              <input
                type="text"
                value={folderForm.name}
                onChange={(event) => setFolderForm((current) => ({ ...current, name: event.target.value }))}
                placeholder="Final selects"
                required
              />
            </label>

            <label className="field">
              <span>Type</span>
              <select
                value={folderForm.kind}
                onChange={(event) => setFolderForm((current) => ({ ...current, kind: event.target.value }))}
              >
                {folderKindOptions.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Parent</span>
              <select
                value={folderForm.parentId}
                onChange={(event) => setFolderForm((current) => ({ ...current, parentId: event.target.value }))}
              >
                <option value="none">No parent</option>
                {flatFolders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {formatFolderLabel(folder)}
                  </option>
                ))}
              </select>
            </label>

            <button className="secondary-button" type="submit" disabled={isSavingFolder}>
              {isSavingFolder ? 'Creating...' : 'Create folder'}
            </button>
          </form>
        </section>
      </aside>

      <main className="workspace-main" id="library">
        <header className="topbar">
          <div className="topbar__left">
            <label className="search-field">
              <span>Search</span>
              <input
                type="search"
                placeholder="Project, file, tag, photographer"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
            </label>

            <div className="folder-pill">
              <span>Current folder</span>
              <strong>{activeFolder?.name || 'All Media'}</strong>
            </div>
          </div>

          <div className="topbar__right">
            <div className="view-toggle" aria-label="View mode">
              <button
                className={viewMode === 'gallery' ? 'active' : ''}
                type="button"
                aria-pressed={viewMode === 'gallery'}
                onClick={() => setViewMode('gallery')}
              >
                Gallery
              </button>
              <button
                className={viewMode === 'list' ? 'active' : ''}
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
              >
                List
              </button>
            </div>

            {oneDriveConnection.connected ? (
              <button
                className="secondary-button secondary-button--compact"
                type="button"
                onClick={handleDisconnectOneDrive}
                disabled={isDisconnectingOneDrive}
              >
                {isDisconnectingOneDrive ? 'Disconnecting...' : 'Disconnect OneDrive'}
              </button>
            ) : (
              <button
                className="primary-button"
                type="button"
                onClick={handleConnectOneDrive}
                disabled={isConnectingOneDrive}
              >
                {isConnectingOneDrive ? 'Connecting...' : 'Connect OneDrive'}
              </button>
            )}
            <div className="profile-chip">
              <div className="avatar" aria-label={`${currentUser?.name || 'Admin'} profile`}>
                {currentUser?.initials || 'AD'}
              </div>
              <div className="profile-chip__copy">
                <strong>{currentUser?.name || 'Admin Director'}</strong>
                <span>{currentUser?.email || 'admin@paradigm.it'}</span>
              </div>
              <button className="text-button" type="button" onClick={onLogout}>
                Log out
              </button>
            </div>
          </div>
        </header>

        <div className="workspace-content">
          <section className="hero-panel">
            <div className="hero-panel__copy">
              <p className="eyebrow">Operations Cockpit</p>
              <h1>Keep creative delivery, review, and featured publishing aligned in one workspace.</h1>
              <p className="lead">
                Employees can sort incoming media faster, maintain metadata quality, and move executive-ready
                selections from intake to approval without losing context.
              </p>

              <div className="breadcrumb">
                {breadcrumb.map((item) => (
                  <span key={item.id}>{item.name}</span>
                ))}
              </div>
            </div>

            <div className="hero-panel__status">
              <div className="connection-card">
                <StatusBadge status={status} />
                <div className="connection-card__copy">
                  <strong>
                    {status === 'online'
                      ? 'API connection stable'
                      : status === 'checking'
                        ? 'Checking connection'
                        : 'Preview mode active'}
                  </strong>
                  <p>{message || 'The workspace can sync folders, metadata, and featured picks.'}</p>
                </div>
              </div>

              <div className="connection-card">
                <StatusBadge
                  status={oneDriveConnection.connected ? 'online' : 'offline'}
                  label="OneDrive"
                />
                <div className="connection-card__copy">
                  <strong>
                    {oneDriveConnection.connected ? 'OneDrive connected' : 'OneDrive not connected'}
                  </strong>
                  <p>
                    {oneDriveConnection.connected
                      ? `${oneDriveConnection.account?.displayName || 'Microsoft account'} is linked for sync.`
                      : 'Connect Microsoft OneDrive to authorize cloud sync and import access.'}
                  </p>
                </div>
              </div>

              <div className="hero-mini-grid">
                <article>
                  <span>In view</span>
                  <strong>{visibleAssets.length}</strong>
                  <p>Assets in the current filtered set.</p>
                </article>
                <article>
                  <span>Ready</span>
                  <strong>{readyCount}</strong>
                  <p>Assets prepared for publication.</p>
                </article>
                <article>
                  <span>Featured</span>
                  <strong>{featuredCount}</strong>
                  <p>Highlighted items for campaigns.</p>
                </article>
              </div>

              {error ? <p className="message message--warning">{error}</p> : null}
              {saveMessage ? <p className="message message--success">{saveMessage}</p> : null}
              {loading ? <p className="message">Loading workspace data...</p> : null}
            </div>
          </section>

          <section className="summary-grid" aria-label="Workspace summary">
            {(workspace.summary || []).map((item) => (
              <SummaryCard key={item.label} label={item.label} value={item.value} note={item.note} />
            ))}
          </section>

          <section className="toolbar-row">
            <div className="section-intro section-intro--inline">
              <div>
                <p className="eyebrow">Filter</p>
                <h2>Workspace controls</h2>
              </div>
            </div>

            <div className="toolbar-controls">
              <div className="toolbar-group" aria-label="Category filters">
                {categories.map((category) => (
                  <button
                    key={category}
                    className={`filter-chip ${category === activeCategory ? 'active' : ''}`}
                    type="button"
                    onClick={() => setActiveCategory(category)}
                  >
                    {category}
                  </button>
                ))}
              </div>

              <div className="toolbar-selects">
                <label className="compact-select">
                  <span>Photographer</span>
                  <select value={activePhotographer} onChange={(event) => setActivePhotographer(event.target.value)}>
                    {photographers.map((photographer) => (
                      <option key={photographer} value={photographer}>
                        {photographer}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="compact-select">
                  <span>Sort</span>
                  <select value={sortMode} onChange={(event) => setSortMode(event.target.value)}>
                    {sortOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  className={`secondary-button secondary-button--compact ${bulkMode ? 'secondary-button--active' : ''}`}
                  type="button"
                  onClick={() => setBulkMode((current) => !current)}
                >
                  {bulkMode ? 'Exit bulk mode' : 'Bulk select'}
                </button>
              </div>
            </div>

            <p className="results-copy">{sortedVisibleAssets.length} assets in view</p>
          </section>

          <section className="content-grid">
            <div className="library-column">
              <section className="composer-panel">
                <div className="composer-panel__intro">
                  <div>
                    <p className="eyebrow">Add Asset</p>
                    <h2>Stage a new delivery</h2>
                  </div>
                  <p className="subtle-copy">
                    Add the essential metadata first, then refine tags and featured placement once the asset lands.
                  </p>
                </div>

                <form className="composer-form" onSubmit={handleAssetCreate}>
                  <div className="field-grid field-grid--double">
                    <label className="field">
                      <span>File name</span>
                      <input
                        type="text"
                        value={newAssetForm.name}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, name: event.target.value }))}
                        placeholder="sunset-hero.jpg"
                        required
                      />
                    </label>
                    <label className="field">
                      <span>Title</span>
                      <input
                        type="text"
                        value={newAssetForm.title}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, title: event.target.value }))}
                        placeholder="Sunset Hero"
                        required
                      />
                    </label>
                  </div>

                  <div className="field-grid field-grid--triple">
                    <label className="field">
                      <span>Category</span>
                      <input
                        type="text"
                        value={newAssetForm.category}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, category: event.target.value }))}
                        placeholder="Ceremony"
                        required
                      />
                    </label>
                    <label className="field">
                      <span>Status</span>
                      <select
                        value={newAssetForm.status}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, status: event.target.value }))}
                      >
                        {assetStatusOptions.map((statusOption) => (
                          <option key={statusOption} value={statusOption}>
                            {statusOption}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Folder</span>
                      <select
                        value={newAssetForm.folderId}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, folderId: event.target.value }))}
                      >
                        {flatFolders.map((folder) => (
                          <option key={folder.id} value={folder.id}>
                            {formatFolderLabel(folder)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="field-grid field-grid--double">
                    <label className="field">
                      <span>Project</span>
                      <input
                        type="text"
                        value={newAssetForm.project}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, project: event.target.value }))}
                        required
                      />
                    </label>
                    <label className="field">
                      <span>Photographer</span>
                      <input
                        type="text"
                        value={newAssetForm.photographer}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, photographer: event.target.value }))}
                        required
                      />
                    </label>
                  </div>

                  <div className="field-grid field-grid--quad">
                    <label className="field">
                      <span>Shoot date</span>
                      <input
                        type="date"
                        value={newAssetForm.shootDate}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, shootDate: event.target.value }))}
                        required
                      />
                    </label>
                    <label className="field">
                      <span>Size</span>
                      <input
                        type="text"
                        value={newAssetForm.sizeLabel}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, sizeLabel: event.target.value }))}
                      />
                    </label>
                    <label className="field">
                      <span>Orientation</span>
                      <select
                        value={newAssetForm.orientation}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, orientation: event.target.value }))}
                      >
                        <option value="Landscape">Landscape</option>
                        <option value="Portrait">Portrait</option>
                        <option value="Square">Square</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>Preview style</span>
                      <select
                        value={newAssetForm.accent}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, accent: event.target.value }))}
                      >
                        {accentOptions.map((accent, index) => (
                          <option key={accent} value={accent}>
                            Style {index + 1}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="field">
                    <span>Description</span>
                    <textarea
                      value={newAssetForm.description}
                      onChange={(event) => setNewAssetForm((current) => ({ ...current, description: event.target.value }))}
                      rows={3}
                    />
                  </label>

                  <div className="field-grid field-grid--double">
                    <label className="field">
                      <span>Tags</span>
                      <input
                        type="text"
                        value={newAssetForm.tags}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, tags: event.target.value }))}
                        placeholder="sunset, hero, flowers"
                      />
                    </label>

                    <label className="checkbox-field checkbox-card">
                      <input
                        type="checkbox"
                        checked={newAssetForm.featured}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, featured: event.target.checked }))}
                      />
                      <span>Feature this asset in highlighted collections</span>
                    </label>
                  </div>

                  <button className="secondary-button secondary-button--strong" type="submit" disabled={isCreatingAsset}>
                    {isCreatingAsset ? 'Creating...' : 'Create asset'}
                  </button>
                </form>
              </section>

              <section className="library-panel">
                <div className="library-panel__header">
                  <div>
                    <p className="eyebrow">Library</p>
                    <h2>{viewMode === 'gallery' ? 'Editorial gallery' : 'List view'}</h2>
                  </div>
                  <span>Selected folder: {activeFolder?.name || 'All Media'}</span>
                </div>

                {viewMode === 'gallery' ? (
                  sortedVisibleAssets.length ? (
                    <div className="asset-grid">
                      {sortedVisibleAssets.map((asset) => (
                        <AssetCard
                          key={asset.id}
                          asset={asset}
                          isActive={selectedAsset?.id === asset.id}
                          onSelect={setSelectedAssetId}
                          bulkMode={bulkMode}
                          isSelected={selectedAssetIds.includes(asset.id)}
                          onToggleSelect={toggleAssetSelection}
                          onQuickStatus={(assetId, status) => handleQuickAssetUpdate(assetId, { status }, 'Asset updated.')}
                          onQuickFeature={(assetId, featured) => handleQuickAssetUpdate(assetId, { featured }, 'Asset updated.')}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="empty-panel">
                      <strong>No assets match this view</strong>
                      <p>Try another folder, clear the search, or loosen the active filters.</p>
                    </div>
                  )
                ) : (
                  sortedVisibleAssets.length ? (
                    <AssetTable
                      assets={sortedVisibleAssets}
                      selectedAssetId={selectedAsset?.id}
                      onSelect={setSelectedAssetId}
                      bulkMode={bulkMode}
                      selectedAssetIds={selectedAssetIds}
                      onToggleSelect={toggleAssetSelection}
                    />
                  ) : (
                    <div className="empty-panel">
                      <strong>No assets match this view</strong>
                      <p>Try another folder, clear the search, or loosen the active filters.</p>
                    </div>
                  )
                )}
              </section>

              <section className="library-panel" id="review">
                <div className="library-panel__header">
                  <div>
                    <p className="eyebrow">Review Queue</p>
                    <h2>Needs attention</h2>
                  </div>
                  <span>{reviewAssets.length} assets waiting on tags, category, or approval</span>
                </div>

                {reviewAssets.length ? (
                  <div className="queue-grid">
                    {reviewAssets.map((asset) => (
                      <QueueCard
                        key={asset.id}
                        asset={asset}
                        label={asset.status === 'Needs Tags' ? 'Metadata pass recommended' : 'Ready for curator review'}
                        tone={asset.status === 'Needs Tags' ? 'amber' : 'clay'}
                        onSelect={setSelectedAssetId}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="empty-panel">
                    <strong>Review queue is clear</strong>
                    <p>Everything in this view is currently marked ready.</p>
                  </div>
                )}
              </section>

              <section className="library-panel" id="featured">
                <div className="library-panel__header">
                  <div>
                    <p className="eyebrow">Featured Picks</p>
                    <h2>Curated hero selections</h2>
                  </div>
                  <span>{featuredAssets.length} assets pinned for campaigns, galleries, and hero placements</span>
                </div>

                {featuredAssets.length ? (
                  <div className="featured-grid">
                    {featuredAssets.map((asset) => (
                      <button
                        key={asset.id}
                        className={`featured-card ${selectedAsset?.id === asset.id ? 'active' : ''}`}
                        type="button"
                        onClick={() => setSelectedAssetId(asset.id)}
                      >
                        <div className="featured-card__preview" style={{ background: asset.accent }}>
                          <span className="featured-card__project">{asset.project}</span>
                        </div>
                        <div className="featured-card__body">
                          <div className="featured-card__header">
                            <strong>{asset.title}</strong>
                            <span className="mini-flag">Featured</span>
                          </div>
                          <p>{asset.description}</p>
                          <div className="featured-card__footer">
                            <span className="badge">{asset.category}</span>
                            <span>{asset.photographer}</span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="empty-panel">
                    <strong>No featured picks in this view</strong>
                    <p>Mark assets as featured from the edit panel to surface them here.</p>
                  </div>
                )}
              </section>
            </div>

            <aside className="detail-column">
              {bulkMode ? (
                <section className="detail-panel bulk-panel">
                  <div className="section-intro">
                    <p className="eyebrow">Bulk Actions</p>
                    <h2>{selectedAssetIds.length} selected</h2>
                    <p className="subtle-copy">Apply quick curation changes across multiple assets at once.</p>
                  </div>

                  <div className="bulk-actions">
                    <button className="secondary-button" type="button" onClick={() => handleBulkUpdate({ status: 'Ready' }, 'Selected assets marked ready.')}>
                      Mark ready
                    </button>
                    <button className="secondary-button" type="button" onClick={() => handleBulkUpdate({ status: 'Review' }, 'Selected assets moved to review.')}>
                      Send to review
                    </button>
                    <button className="secondary-button" type="button" onClick={() => handleBulkUpdate({ featured: true }, 'Selected assets featured.')}>
                      Feature selected
                    </button>
                    <button className="secondary-button" type="button" onClick={() => handleBulkUpdate({ featured: false }, 'Selected assets unfeatured.')}>
                      Remove featured
                    </button>
                    <button className="text-button" type="button" onClick={() => setSelectedAssetIds([])}>
                      Clear selection
                    </button>
                  </div>
                </section>
              ) : null}

              <section className="detail-panel">
                <div className="section-intro">
                  <p className="eyebrow">Edit Asset</p>
                  <h2>Selection details</h2>
                  <p className="subtle-copy">Keep metadata, placement, and featured status consistent across the library.</p>
                </div>

                {selectedAsset && sortedVisibleAssets.some((asset) => asset.id === selectedAsset.id) ? (
                  <form className="stack-form" onSubmit={handleAssetSave}>
                    <div className="detail-preview" style={{ background: selectedAsset.accent }}>
                      <div className="detail-preview__meta">
                        <span>{selectedAsset.project}</span>
                        <strong>{selectedAsset.orientation}</strong>
                      </div>
                    </div>

                    <div className="detail-headline">
                      <strong>{selectedAsset.name}</strong>
                      <p>{selectedAsset.description}</p>
                    </div>

                    <dl className="detail-metadata">
                      <div>
                        <dt>File size</dt>
                        <dd>{selectedAsset.sizeLabel}</dd>
                      </div>
                      <div>
                        <dt>Status</dt>
                        <dd>
                          <span className={`status-pill ${getStatusTone(selectedAsset.status)}`}>{selectedAsset.status}</span>
                        </dd>
                      </div>
                      <div>
                        <dt>Photographer</dt>
                        <dd>{selectedAsset.photographer}</dd>
                      </div>
                    </dl>

                    <label className="field">
                      <span>Title</span>
                      <input
                        type="text"
                        value={assetForm.title}
                        onChange={(event) => setAssetForm((current) => ({ ...current, title: event.target.value }))}
                        required
                      />
                    </label>

                    <div className="field-grid field-grid--double">
                      <label className="field">
                        <span>Category</span>
                        <input
                          type="text"
                          value={assetForm.category}
                          onChange={(event) => setAssetForm((current) => ({ ...current, category: event.target.value }))}
                          required
                        />
                      </label>
                      <label className="field">
                        <span>Status</span>
                        <select
                          value={assetForm.status}
                          onChange={(event) => setAssetForm((current) => ({ ...current, status: event.target.value }))}
                        >
                          {assetStatusOptions.map((statusOption) => (
                            <option key={statusOption} value={statusOption}>
                              {statusOption}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="field-grid field-grid--double">
                      <label className="field">
                        <span>Project</span>
                        <input
                          type="text"
                          value={assetForm.project}
                          onChange={(event) => setAssetForm((current) => ({ ...current, project: event.target.value }))}
                          required
                        />
                      </label>
                      <label className="field">
                        <span>Photographer</span>
                        <input
                          type="text"
                          value={assetForm.photographer}
                          onChange={(event) => setAssetForm((current) => ({ ...current, photographer: event.target.value }))}
                          required
                        />
                      </label>
                    </div>

                    <div className="field-grid field-grid--double">
                      <label className="field">
                        <span>Shoot date</span>
                        <input
                          type="date"
                          value={assetForm.shootDate}
                          onChange={(event) => setAssetForm((current) => ({ ...current, shootDate: event.target.value }))}
                          required
                        />
                      </label>
                      <label className="field">
                        <span>Folder</span>
                        <select
                          value={assetForm.folderId}
                          onChange={(event) => setAssetForm((current) => ({ ...current, folderId: event.target.value }))}
                        >
                          {flatFolders.map((folder) => (
                            <option key={folder.id} value={folder.id}>
                              {formatFolderLabel(folder)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="field">
                      <span>Description</span>
                      <textarea
                        value={assetForm.description}
                        onChange={(event) => setAssetForm((current) => ({ ...current, description: event.target.value }))}
                        rows={4}
                      />
                    </label>

                    <label className="field">
                      <span>Tags</span>
                      <input
                        type="text"
                        value={assetForm.tags}
                        onChange={(event) => setAssetForm((current) => ({ ...current, tags: event.target.value }))}
                      />
                    </label>

                    <TagPreview value={assetForm.tags} />

                    <label className="checkbox-field checkbox-card">
                      <input
                        type="checkbox"
                        checked={assetForm.featured}
                        onChange={(event) => setAssetForm((current) => ({ ...current, featured: event.target.checked }))}
                      />
                      <span>Keep this asset in featured selections</span>
                    </label>

                    <button className="primary-button primary-button--full" type="submit" disabled={isSavingAsset}>
                      {isSavingAsset ? 'Saving...' : 'Save asset'}
                    </button>
                  </form>
                ) : (
                  <p className="message">Choose an asset from the library to edit its details.</p>
                )}
              </section>

              <section className="detail-panel">
                <div className="section-intro">
                  <p className="eyebrow">Activity</p>
                  <h2>Recent sync log</h2>
                  <p className="subtle-copy">Updates from OneDrive deliveries, metadata passes, and gallery preparation.</p>
                </div>

                {(workspace.activity || []).length ? (
                  <ul className="activity-list">
                    {(workspace.activity || []).map((item) => (
                      <ActivityItem key={item.id} item={item} />
                    ))}
                  </ul>
                ) : (
                  <div className="empty-panel">
                    <strong>No recent activity</strong>
                    <p>Sync jobs and workflow updates will appear here.</p>
                  </div>
                )}
              </section>
            </aside>
          </section>
        </div>
      </main>
    </div>
  );
}
