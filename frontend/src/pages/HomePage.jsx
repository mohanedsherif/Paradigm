import { useEffect, useState } from 'react';
import {
  createAsset,
  createFolder,
  createSyncJob,
  updateAsset,
  updateAssetTags,
  updateFolder
} from '../services/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { useBackendStatus } from '../hooks/useBackendStatus.js';
import { useMediaWorkspace } from '../hooks/useMediaWorkspace.js';

const assetStatusOptions = ['Ready', 'Needs Tags', 'Review'];
const folderKindOptions = ['section', 'photographer', 'year', 'event', 'stage', 'project'];
const syncToneOptions = ['blue', 'amber', 'green'];
const accentOptions = [
  'linear-gradient(135deg, #c96a2b 0%, #f7c98d 52%, #81462e 100%)',
  'linear-gradient(135deg, #6e4b5f 0%, #cfa2b5 48%, #f4d1b8 100%)',
  'linear-gradient(135deg, #0a4d68 0%, #31a7c4 50%, #f0d49e 100%)',
  'linear-gradient(135deg, #20465a 0%, #6fb8cf 42%, #eff4f7 100%)',
  'linear-gradient(135deg, #1a2531 0%, #677789 48%, #d8c7ba 100%)'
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

export function HomePage() {
  const { status, message } = useBackendStatus();
  const { workspace, loading, error, setError, refreshWorkspace } = useMediaWorkspace();
  const [activeFolderId, setActiveFolderId] = useState('all');
  const [viewMode, setViewMode] = useState('gallery');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [selectedAssetId, setSelectedAssetId] = useState('asset-001');
  const [assetForm, setAssetForm] = useState(toAssetForm(null));
  const [newAssetForm, setNewAssetForm] = useState(createDefaultAssetForm('all'));
  const [folderForm, setFolderForm] = useState({ name: '', kind: 'stage', parentId: 'all' });
  const [folderEditForm, setFolderEditForm] = useState(toFolderEditForm(null));
  const [syncForm, setSyncForm] = useState({
    source: 'OneDrive',
    status: 'pending',
    tone: 'amber',
    title: '',
    detail: '',
    processedCount: 0
  });
  const [isSavingAsset, setIsSavingAsset] = useState(false);
  const [isCreatingAsset, setIsCreatingAsset] = useState(false);
  const [isSavingFolder, setIsSavingFolder] = useState(false);
  const [isUpdatingFolder, setIsUpdatingFolder] = useState(false);
  const [isSavingSyncJob, setIsSavingSyncJob] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  const flatFolders = flattenFolders(workspace.folders || []);
  const activeFolder = flatFolders.find((folder) => folder.id === activeFolderId) || flatFolders[0];
  const selectedFolderIds = activeFolder ? collectFolderIds(activeFolder, []) : [];

  const visibleAssets = (workspace.assets || []).filter((asset) => {
    const inFolder = activeFolderId === 'all' || selectedFolderIds.includes(asset.folderId);
    const inCategory = activeCategory === 'All' || asset.category === activeCategory;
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
    return inFolder && inCategory && matchesSearch;
  });

  const selectedAsset = visibleAssets.find((asset) => asset.id === selectedAssetId)
    || workspace.assets?.find((asset) => asset.id === selectedAssetId)
    || visibleAssets[0]
    || null;
  const categories = ['All', ...(workspace.filters?.categories || [])];
  const breadcrumb = activeFolder?.trail || [{ id: 'all', name: 'All Media' }];

  useEffect(() => {
    if (selectedAsset) {
      setSelectedAssetId(selectedAsset.id);
      setAssetForm(toAssetForm(selectedAsset));
    }
  }, [selectedAsset?.id]);

  useEffect(() => {
    setFolderEditForm(toFolderEditForm(activeFolder));
    setNewAssetForm((current) => ({
      ...current,
      folderId: activeFolder?.id || 'all'
    }));
  }, [activeFolder?.id]);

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

  async function handleSyncJobCreate(event) {
    event.preventDefault();
    setIsSavingSyncJob(true);
    setSaveMessage('');
    setError('');

    try {
      const now = new Date().toISOString();
      await createSyncJob({
        source: syncForm.source,
        status: syncForm.status,
        tone: syncForm.tone,
        title: syncForm.title,
        detail: syncForm.detail,
        processedCount: Number(syncForm.processedCount) || 0,
        startedAt: now,
        completedAt: syncForm.status === 'completed' ? now : null
      });

      await refreshWorkspace();
      setSyncForm({
        source: 'OneDrive',
        status: 'pending',
        tone: 'amber',
        title: '',
        detail: '',
        processedCount: 0
      });
      setSaveMessage('Sync job recorded.');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setIsSavingSyncJob(false);
    }
  }

  const parentFolderOptions = [
    { id: 'none', label: 'No parent' },
    ...flatFolders
      .filter((folder) => folder.id !== activeFolder?.id)
      .map((folder) => ({
        id: folder.id,
        label: folder.trail.map((item) => item.name).join(' / ')
      }))
  ];

  return (
    <div className="dashboard-shell media-shell">
      <aside className="sidebar media-sidebar" aria-label="Paradigm navigation">
        <div className="brand">
          <span className="brand__mark">P</span>
          <div>
            <strong>Paradigm</strong>
            <span>Media workspace</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          <p>Workspace</p>
          <a className="active" href="#library">
            <span>MG</span>
            Media Gallery
          </a>
          <a href="#review">
            <span>RV</span>
            Review Queue
          </a>
          <a href="#featured">
            <span>FT</span>
            Featured Picks
          </a>
        </nav>

        <section className="folder-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Folders</p>
              <h2>OneDrive structure</h2>
            </div>
          </div>

          <ul className="folder-tree">
            {(workspace.folders || []).map((node) => (
              <FolderBranch
                key={node.id}
                node={node}
                activeFolderId={activeFolderId}
                onSelect={setActiveFolderId}
              />
            ))}
          </ul>

          {activeFolder ? (
            <form className="stack-form stack-form--compact" onSubmit={handleFolderUpdate}>
              <div className="form-heading">
                <strong>Rename or move folder</strong>
                <span>Update the selected folder name, type, or parent location.</span>
              </div>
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
                <span>Kind</span>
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
          ) : null}

          <form className="stack-form" onSubmit={handleFolderCreate}>
            <div className="form-heading">
              <strong>New folder</strong>
              <span>Add structure without touching OneDrive yet.</span>
            </div>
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
              <span>Kind</span>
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
              <span>Parent folder</span>
              <select
                value={folderForm.parentId}
                onChange={(event) => setFolderForm((current) => ({ ...current, parentId: event.target.value }))}
              >
                <option value="none">No parent</option>
                {flatFolders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.trail.map((item) => item.name).join(' / ')}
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

      <main className="workspace" id="library">
        <header className="topbar media-topbar">
          <button className="icon-button" type="button" aria-label="Open menu">
            <span />
            <span />
            <span />
          </button>

          <label className="search-field">
            <span>Search</span>
            <input
              type="search"
              placeholder="Search project, file, tag, photographer"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </label>

          <div className="view-toggle" role="tablist" aria-label="View mode">
            <button
              className={viewMode === 'gallery' ? 'active' : ''}
              type="button"
              onClick={() => setViewMode('gallery')}
            >
              Gallery
            </button>
            <button
              className={viewMode === 'list' ? 'active' : ''}
              type="button"
              onClick={() => setViewMode('list')}
            >
              List
            </button>
          </div>

          <button className="primary-button" type="button">Connect OneDrive</button>
          <div className="avatar" aria-label="Admin profile">AD</div>
        </header>

        <div className="workspace__content">
          <section className="hero-card media-hero">
            <div>
              <p className="eyebrow">Photo System</p>
              <h1>Organize photographer deliveries into a clean searchable gallery.</h1>
              <p className="lead">
                Use folders for structure, metadata for control, and Azure embeddings later for semantic search across events, campaigns, and featured assets.
              </p>

              <div className="breadcrumb">
                {breadcrumb.map((item) => (
                  <span key={item.id}>{item.name}</span>
                ))}
              </div>
            </div>

            <div className="hero-card__panel">
              <StatusBadge status={status} />
              <p className="message">{message || 'Media workspace API is available for the gallery experience.'}</p>
              {error ? <p className="message message--warning">{error}</p> : null}
              {saveMessage ? <p className="message message--success">{saveMessage}</p> : null}
              {loading ? <p className="message">Loading workspace data...</p> : null}
            </div>
          </section>

          <section className="stats-grid" aria-label="Workspace summary">
            {(workspace.summary || []).map((item) => (
              <article key={item.label} className="stat-card">
                <span>{item.label}</span>
                <strong>{item.value}</strong>
                <p>{item.note}</p>
              </article>
            ))}
          </section>

          <section className="control-row">
            <div className="chip-row" aria-label="Category filters">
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

            <p className="results-copy">{visibleAssets.length} assets in view</p>
          </section>

          <section className="content-grid">
            <div className="asset-panel">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Library</p>
                  <h2>{viewMode === 'gallery' ? 'Gallery view' : 'List view'}</h2>
                </div>
                <span>Selected folder: {activeFolder?.name || 'All Media'}</span>
              </div>

              <div className="panel inline-panel">
                <form className="stack-form" onSubmit={handleAssetCreate}>
                  <div className="section-heading compact">
                    <div>
                      <p className="eyebrow">Create</p>
                      <h2>Add asset</h2>
                    </div>
                  </div>

                  <div className="field-grid">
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

                  <div className="field-grid">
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
                  </div>

                  <div className="field-grid">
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

                  <div className="field-grid">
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
                      <span>Folder</span>
                      <select
                        value={newAssetForm.folderId}
                        onChange={(event) => setNewAssetForm((current) => ({ ...current, folderId: event.target.value }))}
                      >
                        {flatFolders.map((folder) => (
                          <option key={folder.id} value={folder.id}>
                            {folder.trail.map((item) => item.name).join(' / ')}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="field-grid field-grid--triple">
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

                  <label className="field">
                    <span>Tags</span>
                    <input
                      type="text"
                      value={newAssetForm.tags}
                      onChange={(event) => setNewAssetForm((current) => ({ ...current, tags: event.target.value }))}
                      placeholder="sunset, hero, flowers"
                    />
                  </label>

                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={newAssetForm.featured}
                      onChange={(event) => setNewAssetForm((current) => ({ ...current, featured: event.target.checked }))}
                    />
                    <span>Start as featured</span>
                  </label>

                  <button className="secondary-button" type="submit" disabled={isCreatingAsset}>
                    {isCreatingAsset ? 'Creating...' : 'Create asset'}
                  </button>
                </form>
              </div>

              {viewMode === 'gallery' ? (
                <div className="gallery-grid">
                  {visibleAssets.map((asset) => (
                    <button
                      key={asset.id}
                      className={`gallery-card ${selectedAsset?.id === asset.id ? 'active' : ''}`}
                      type="button"
                      onClick={() => setSelectedAssetId(asset.id)}
                    >
                      <div className="gallery-card__preview" style={{ background: asset.accent }}>
                        <span>{asset.project}</span>
                      </div>
                      <div className="gallery-card__body">
                        <div className="gallery-card__meta">
                          <strong>{asset.title}</strong>
                          <span>{asset.sizeLabel}</span>
                        </div>
                        <p>{asset.description}</p>
                        <div className="gallery-card__footer">
                          <span className="badge">{asset.category}</span>
                          <span className={`status-pill status-pill--${asset.status.toLowerCase().replaceAll(' ', '-')}`}>
                            {asset.status}
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="table-card">
                  <table className="asset-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Project</th>
                        <th>Category</th>
                        <th>Photographer</th>
                        <th>Status</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleAssets.map((asset) => (
                        <tr
                          key={asset.id}
                          className={selectedAsset?.id === asset.id ? 'active' : ''}
                          onClick={() => setSelectedAssetId(asset.id)}
                        >
                          <td>{asset.title}</td>
                          <td>{asset.project}</td>
                          <td>{asset.category}</td>
                          <td>{asset.photographer}</td>
                          <td>{asset.status}</td>
                          <td>{asset.shootDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <aside className="detail-column">
              <div className="panel detail-panel">
                <div className="section-heading compact">
                  <div>
                    <p className="eyebrow">Selection</p>
                    <h2>Edit asset</h2>
                  </div>
                </div>

                {selectedAsset ? (
                  <form className="stack-form" onSubmit={handleAssetSave}>
                    <div className="detail-preview" style={{ background: selectedAsset.accent }}>
                      <span>{selectedAsset.orientation}</span>
                    </div>

                    <div className="detail-copy">
                      <strong>{selectedAsset.name}</strong>
                      <p>Update metadata, tags, folder placement, and gallery readiness from one panel.</p>
                    </div>

                    <label className="field">
                      <span>Title</span>
                      <input
                        type="text"
                        value={assetForm.title}
                        onChange={(event) => setAssetForm((current) => ({ ...current, title: event.target.value }))}
                        required
                      />
                    </label>

                    <div className="field-grid">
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

                    <div className="field-grid">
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

                    <div className="field-grid">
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
                              {folder.trail.map((item) => item.name).join(' / ')}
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
                        placeholder="sunset, ceremony, flowers"
                      />
                    </label>

                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={assetForm.featured}
                        onChange={(event) => setAssetForm((current) => ({ ...current, featured: event.target.checked }))}
                      />
                      <span>Featured asset</span>
                    </label>

                    <button className="secondary-button" type="submit" disabled={isSavingAsset}>
                      {isSavingAsset ? 'Saving...' : 'Save asset'}
                    </button>
                  </form>
                ) : (
                  <p className="message">No assets match the current filter.</p>
                )}
              </div>

              <div className="panel activity-panel">
                <div className="section-heading compact">
                  <div>
                    <p className="eyebrow">Activity</p>
                    <h2>Ingestion queue</h2>
                  </div>
                </div>

                <ul className="activity-list">
                  {(workspace.activity || []).map((item) => (
                    <li key={item.id}>
                      <span className={`activity-dot ${item.tone}`} />
                      <div>
                        <strong>{item.title}</strong>
                        <p>{item.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>

                <form className="stack-form stack-form--compact" onSubmit={handleSyncJobCreate}>
                  <div className="form-heading">
                    <strong>Record sync job</strong>
                    <span>Track manual imports until OneDrive automation is connected.</span>
                  </div>
                  <label className="field">
                    <span>Title</span>
                    <input
                      type="text"
                      value={syncForm.title}
                      onChange={(event) => setSyncForm((current) => ({ ...current, title: event.target.value }))}
                      placeholder="12 edited files imported"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Details</span>
                    <textarea
                      value={syncForm.detail}
                      onChange={(event) => setSyncForm((current) => ({ ...current, detail: event.target.value }))}
                      rows={3}
                      placeholder="Describe the upload or review step."
                    />
                  </label>
                  <div className="field-grid">
                    <label className="field">
                      <span>Status</span>
                      <select
                        value={syncForm.status}
                        onChange={(event) => setSyncForm((current) => ({ ...current, status: event.target.value }))}
                      >
                        <option value="pending">pending</option>
                        <option value="completed">completed</option>
                        <option value="running">running</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>Tone</span>
                      <select
                        value={syncForm.tone}
                        onChange={(event) => setSyncForm((current) => ({ ...current, tone: event.target.value }))}
                      >
                        {syncToneOptions.map((tone) => (
                          <option key={tone} value={tone}>
                            {tone}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="field">
                    <span>Processed count</span>
                    <input
                      type="number"
                      min="0"
                      value={syncForm.processedCount}
                      onChange={(event) => setSyncForm((current) => ({ ...current, processedCount: event.target.value }))}
                    />
                  </label>
                  <button className="secondary-button" type="submit" disabled={isSavingSyncJob}>
                    {isSavingSyncJob ? 'Recording...' : 'Add sync job'}
                  </button>
                </form>
              </div>
            </aside>
          </section>
        </div>
      </main>
    </div>
  );
}
