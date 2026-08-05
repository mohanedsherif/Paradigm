import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';
import { ParadigmLogoLockup } from '@shared/components/ParadigmLogoLockup.jsx';
import { cancelTemporaryUpload, publicPhotographerUploadApi, fileToBase64, sha256File, temporaryUploadOffset, uploadTemporaryChunks } from '../services/publicPhotographerUploadApi.js';
import { AccountManagerActionMessage, AccountManagerStatus, useAccountManagerAction, useAccountManagerResource } from '../components/AccountManagerUi.jsx';

function categoryValue(category) {
  return typeof category === 'string' ? category : category.key || category.code || category.id || category.name;
}

export function PublicPhotographerUploadPage() {
  const { publicToken } = useParams();
  const { t } = useTranslation();
  const resource = useAccountManagerResource(() => publicPhotographerUploadApi.getContext(publicToken), `public-upload:${publicToken}`);
  const action = useAccountManagerAction();
  const [files, setFiles] = useState([]);
  const [submitted, setSubmitted] = useState(false);
  const uploadControls = useRef(new Map());
  const context = resource.data || {};
  const task = context.task || {};
  const uploadEvent = context.event || {};
  const limits = context.limits || {};
  const categories = Array.isArray(context.categories) ? context.categories : [];
  const completedCount = files.filter((item) => item.status === 'COMPLETED').length;
  const overallProgress = files.length ? Math.round(files.reduce((sum, item) => sum + (item.progress || 0), 0) / files.length) : 0;
  const readOnly = Boolean(context.readOnly);
  const canSubmit = files.length > 0 && completedCount === files.length && !submitted && !readOnly;

  useEffect(() => {
    const existingFiles = Array.isArray(resource.data?.files) ? resource.data.files : [];
    if (!existingFiles.length) return;
    setFiles((current) => current.length ? current : existingFiles.map((item) => ({
      localId: `server-${item.mediaFileId}`,
      clientFileId: item.clientFileId || `server-${item.mediaFileId}`,
      mediaFileId: item.mediaFileId,
      file: { name: item.originalFilename, size: item.fileSizeBytes, type: item.mimeType || '' },
      category: item.categoryKey,
      status: item.status === 'completed' ? 'COMPLETED' : item.status === 'cancelled' ? 'CANCELLED' : 'FAILED',
      progress: item.percentage || 0,
      error: item.status === 'completed' ? '' : t('accountManager.publicUpload.reselectToRetry', { defaultValue: 'Select this file again to retry the interrupted upload.' }),
      persisted: true,
      canUpload: false,
    })));
  }, [resource.data, t]);

  function selectFiles(event, categoryOverride) {
    if (readOnly) return;
    const selected = Array.from(event.target.files || []);
    const allowedExtensions = new Set((limits.allowedExtensions || []).map((value) => String(value).toLowerCase().replace(/^\./, '')));
    const maximum = Number(limits.maximumFileBytes || limits.maximumTotalBytes) || Number.POSITIVE_INFINITY;
    const selectedCategory = categoryOverride || categoryValue(categories[0] || '');
    setFiles((current) => {
      const replacedIds = new Set();
      const next = selected.map((file, index) => {
        let error = '';
        const extension = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : '';
        if (allowedExtensions.size && !allowedExtensions.has(extension)) error = t('accountManager.publicUpload.invalidType');
        if (file.size > maximum) error = t('accountManager.publicUpload.fileTooLarge');
        const previous = current.find((item) => (
          item.status !== 'COMPLETED'
          && item.file?.name === file.name
          && Number(item.file?.size) === Number(file.size)
          && item.category === selectedCategory
        ));
        if (previous) replacedIds.add(previous.localId);
        const clientFileId = previous?.clientFileId || `${file.name}:${file.size}:${file.lastModified}:${selectedCategory}`;
        return {
          localId: `${clientFileId}-${index}`,
          clientFileId,
          replacesMediaFileId: previous?.mediaFileId || null,
          file,
          relativePath: file.webkitRelativePath || file.name,
          category: selectedCategory,
          status: error ? 'FAILED' : 'READY',
          progress: 0,
          error,
          persisted: false,
          canUpload: !error,
          uploadMode: '',
        };
      });
      return [...current.filter((item) => !replacedIds.has(item.localId)), ...next];
    });
    event.target.value = '';
  }

  function updateFile(localId, patch) {
    setFiles((current) => current.map((item) => item.localId === localId ? { ...item, ...patch } : item));
  }

  async function uploadFile(item) {
    if (readOnly || item.canUpload === false) return;
    let control = uploadControls.current.get(item.localId) || null;
    const resuming = item.status === 'PAUSED' && control?.uploadUrl && control?.mediaFileId;
    updateFile(item.localId, { status: resuming ? 'UPLOADING' : 'INITIALIZING', progress: Math.max(1, item.progress || 0), error: '' });
    let mediaFileId = item.mediaFileId || null;
    try {
      let initialized = null;
      if (!resuming) {
        const sha256 = await sha256File(item.file).catch(() => undefined);
        initialized = await publicPhotographerUploadApi.initializeFile(publicToken, {
          filename: item.file.name,
          relativePath: item.relativePath || item.file.webkitRelativePath || item.file.name,
          mimeType: item.file.type || '',
          size: item.file.size,
          categoryKey: item.category,
          sha256,
          clientFileId: item.clientFileId,
          replacesMediaFileId: item.replacesMediaFileId || item.mediaFileId || undefined,
        });
        mediaFileId = initialized.mediaFileId;
        if (!mediaFileId) throw new Error(t('accountManager.publicUpload.initializeFailed'));
        if (initialized.alreadyCompleted) {
          updateFile(item.localId, { mediaFileId, status: 'COMPLETED', progress: 100, error: '', replacesMediaFileId: null });
          return;
        }
        control = {
          mediaFileId,
          uploadUrl: initialized.uploadUrl || '',
          chunkSizeBytes: initialized.chunkSizeBytes,
          uploadMode: initialized.uploadMode,
          bytesUploaded: 0,
          controller: null,
          pauseRequested: false,
          cancelRequested: false,
        };
        uploadControls.current.set(item.localId, control);
        updateFile(item.localId, { mediaFileId, uploadMode: initialized.uploadMode, status: 'UPLOADING', progress: 2, replacesMediaFileId: null });
      } else {
        mediaFileId = control.mediaFileId;
        control.bytesUploaded = await temporaryUploadOffset(control.uploadUrl, control.bytesUploaded);
        updateFile(item.localId, { mediaFileId, uploadMode: 'resumable', status: 'UPLOADING', progress: Math.max(2, Math.round((control.bytesUploaded / item.file.size) * 95)) });
      }

      let uploaded;
      if (control?.uploadMode === 'resumable' && control.uploadUrl) {
        const controller = new AbortController();
        control.controller = controller;
        control.pauseRequested = false;
        control.cancelRequested = false;
        let lastReportedAt = 0;
        let lastReportedBytes = control.bytesUploaded;
        uploaded = await uploadTemporaryChunks({
          file: item.file,
          uploadUrl: control.uploadUrl,
          chunkSizeBytes: control.chunkSizeBytes,
          startOffset: control.bytesUploaded,
          signal: controller.signal,
          onProgress: async (uploadedBytes, totalBytes) => {
            control.bytesUploaded = uploadedBytes;
            const progress = Math.max(2, Math.round((uploadedBytes / totalBytes) * 95));
            updateFile(item.localId, { progress, bytesUploaded: uploadedBytes });
            const timestamp = Date.now();
            const reportThreshold = Math.max(8 * 1024 * 1024, Math.floor(totalBytes * 0.05));
            if (uploadedBytes < totalBytes && timestamp - lastReportedAt < 1000 && uploadedBytes - lastReportedBytes < reportThreshold) return;
            await publicPhotographerUploadApi.reportProgress(publicToken, mediaFileId, { uploadedBytes, totalBytes, status: 'UPLOADING' }).catch(() => null);
            lastReportedAt = timestamp;
            lastReportedBytes = uploadedBytes;
          },
        });
        const driveItemId = uploaded?.driveItemId || uploaded?.itemId || uploaded?.id;
        if (!driveItemId) throw new Error(t('accountManager.publicUpload.verificationFailed'));
        await publicPhotographerUploadApi.completeFile(publicToken, mediaFileId, {
          driveItemId,
          fileName: item.file.name,
          fileSize: item.file.size,
        });
      } else {
        const contentBase64 = await fileToBase64(item.file);
        uploaded = await publicPhotographerUploadApi.uploadContent(publicToken, mediaFileId, contentBase64);
        updateFile(item.localId, { progress: 95 });
      }
      uploadControls.current.delete(item.localId);
      updateFile(item.localId, { status: 'COMPLETED', progress: 100, error: '' });
    } catch (error) {
      const interrupted = uploadControls.current.get(item.localId);
      if (error?.name === 'AbortError' && interrupted?.pauseRequested) {
        interrupted.controller = null;
        await publicPhotographerUploadApi.reportProgress(publicToken, mediaFileId, {
          uploadedBytes: interrupted.bytesUploaded,
          status: 'PAUSED',
        }).catch(() => null);
        updateFile(item.localId, {
          mediaFileId,
          status: 'PAUSED',
          progress: Math.max(2, Math.round((interrupted.bytesUploaded / item.file.size) * 95)),
          bytesUploaded: interrupted.bytesUploaded,
          error: '',
        });
        return;
      }
      if (error?.name === 'AbortError' && interrupted?.cancelRequested) {
        uploadControls.current.delete(item.localId);
        await publicPhotographerUploadApi.reportProgress(publicToken, mediaFileId, {
          uploadedBytes: interrupted.bytesUploaded,
          status: 'CANCELLED',
          errorCode: 'CLIENT_UPLOAD_CANCELLED',
          errorMessage: t('accountManager.publicUpload.cancelled'),
        }).catch(() => null);
        updateFile(item.localId, { mediaFileId, status: 'CANCELLED', error: t('accountManager.publicUpload.cancelled'), canUpload: false });
        return;
      }
      const message = error?.message || t('accountManager.publicUpload.uploadFailed');
      if (mediaFileId) {
        await publicPhotographerUploadApi.reportProgress(publicToken, mediaFileId, {
          uploadedBytes: 0,
          status: 'FAILED',
          errorCode: 'BROWSER_UPLOAD_FAILED',
          errorMessage: message,
        }).catch(() => null);
      }
      uploadControls.current.delete(item.localId);
      updateFile(item.localId, { mediaFileId, status: 'FAILED', error: message, canUpload: true });
    }
  }

  function pauseUpload(item) {
    const control = uploadControls.current.get(item.localId);
    if (!control?.controller) return;
    control.pauseRequested = true;
    control.cancelRequested = false;
    control.controller.abort();
  }

  async function cancelUpload(item) {
    const control = uploadControls.current.get(item.localId);
    if (!control) return;
    control.cancelRequested = true;
    control.pauseRequested = false;
    if (control.controller) {
      control.controller.abort();
    } else {
      uploadControls.current.delete(item.localId);
      await publicPhotographerUploadApi.reportProgress(publicToken, control.mediaFileId, {
        uploadedBytes: control.bytesUploaded,
        status: 'CANCELLED',
        errorCode: 'CLIENT_UPLOAD_CANCELLED',
        errorMessage: t('accountManager.publicUpload.cancelled'),
      }).catch(() => null);
      updateFile(item.localId, { status: 'CANCELLED', error: t('accountManager.publicUpload.cancelled'), canUpload: false });
    }
    if (control.uploadUrl) await cancelTemporaryUpload(control.uploadUrl).catch(() => null);
  }

  async function uploadReady() {
    const pending = files.filter((item) => item.canUpload !== false && ['READY', 'FAILED'].includes(item.status) && !item.error?.includes(t('accountManager.publicUpload.invalidType')) && !item.error?.includes(t('accountManager.publicUpload.fileTooLarge')));
    let cursor = 0;
    const workers = Array.from({ length: Math.min(3, pending.length) }, async () => {
      while (cursor < pending.length) {
        const item = pending[cursor];
        cursor += 1;
        await uploadFile(item);
      }
    });
    await Promise.all(workers);
  }

  async function finalize() {
    const result = await action.run(() => publicPhotographerUploadApi.submit(publicToken), t('accountManager.publicUpload.submitted'));
    if (result) setSubmitted(true);
  }

  const statusSummary = useMemo(() => ({
    ready: files.filter((item) => item.status === 'READY').length,
    uploading: files.filter((item) => ['INITIALIZING', 'UPLOADING', 'PAUSED'].includes(item.status)).length,
    failed: files.filter((item) => ['FAILED', 'CANCELLED'].includes(item.status)).length,
  }), [files]);

  if (resource.loading) return <LoadingState label={t('accountManager.publicUpload.loading')} />;
  if (resource.error) return <main className="portal-center"><EmptyState title={t('accountManager.publicUpload.invalidLink')} message={resource.error} /></main>;
  if (submitted) return <main className="portal-center"><section className="unauthorized-card"><ParadigmLogoLockup compact /><h1>{t('accountManager.publicUpload.thankYou')}</h1><p>{t('accountManager.publicUpload.submittedMessage')}</p></section></main>;

  return (
    <main className="workspace-shell public-photographer-upload">
      <section className="portal-panel">
        <ParadigmLogoLockup compact />
        <p className="eyebrow">Paradigm · Photography Delivery</p>
        <h1>{task.title || uploadEvent.name || uploadEvent.eventName || t('accountManager.publicUpload.title')}</h1>
        <p>{uploadEvent.clientName ? `${uploadEvent.clientName} · ` : ''}{uploadEvent.name || uploadEvent.eventName || ''}</p>
        <dl className="detail-metadata">
          <div><dt>Date</dt><dd>{task.shootDate ? new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(new Date(task.shootDate)) : uploadEvent.date || '-'}</dd></div>
          <div><dt>Venue</dt><dd>{task.venue || uploadEvent.venue || '-'}</dd></div>
          <div><dt>Deadline</dt><dd>{task.deadline || context.expiresAt ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(task.deadline || context.expiresAt)) : '-'}</dd></div>
          <div><dt>Account Manager</dt><dd>{task.accountManagerName || '-'}</dd></div>
          <div><dt>Status</dt><dd><AccountManagerStatus value={context.mediaClosed ? 'COMPLETED' : context.changesRequested ? 'CHANGES_REQUESTED' : readOnly ? 'SUBMITTED' : task.status || 'WAITING_FOR_UPLOAD'} /></dd></div>
        </dl>
        <p>{context.instructions || uploadEvent.instructions || t('accountManager.publicUpload.instructions')}</p>
        {context.mediaClosed ? <p>This event's media has been finalized and is no longer accepting uploads.</p> : null}
        {context.expiresAt ? <p>{t('accountManager.publicUpload.expires', { date: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(context.expiresAt)) })}</p> : null}
      </section>
      {context.changeRequests?.length ? (
        <section className="portal-panel">
          <div className="section-intro"><h2>Changes Requested</h2><p>{context.changeRequests.length} open change request{context.changeRequests.length === 1 ? '' : 's'}</p></div>
          <div className="activity-list">{context.changeRequests.map((request) => <article className="activity-item" key={request.id}><span className="activity-dot activity-dot--blue" /><div><strong>{request.generalMessage || 'Requested changes'}</strong>{request.items?.map((item) => <p key={item.id}>{item.type}: {item.message}</p>)}</div></article>)}</div>
        </section>
      ) : null}
      <section className="portal-panel">
        <div className="section-intro"><h2>Photography Instructions</h2><p>{categories.filter((categoryItem) => (context.progress?.categories?.[categoryValue(categoryItem)]?.completedFiles || 0) > 0).length} / {categories.length} categories uploaded</p></div>
        <div className="photography-category-grid">{categories.map((item) => {
          const key = categoryValue(item);
          const stats = context.progress?.categories?.[key] || {};
          return <article className="portal-card" key={key}><strong>{item.displayName || item.name || key}</strong><span>{stats.completedFiles || 0} images</span><small>{item.required ? 'Required' : 'Optional'}</small></article>;
        })}</div>
      </section>
      <section className="portal-panel">
        <div className="section-intro"><h2>Upload Photography</h2><p>{context.mediaClosed ? 'This event\'s media has been finalized and is no longer accepting uploads.' : readOnly ? 'This delivery has been submitted and is view-only until changes are requested.' : 'Choose one of the two delivery buckets. Paradigm will classify the detailed content automatically.'}</p></div>
        <div className="photographer-intake-grid">
          {categories.map((item) => {
            const key = categoryValue(item);
            const isSetup = key === 'setup';
            return <article className="portal-card photographer-intake-card" key={key}>
              <span className="eyebrow">{isSetup ? '01' : '02'}</span>
              <h3>{item.displayName || item.name || key}</h3>
              <p>{item.description || (isSetup ? 'Stage, podium, backdrop, branding, registration, ballroom, booths, lighting and signage.' : 'People, speakers, guests, activities, crowd, ceremony and networking.')}</p>
              <strong>{files.filter((file) => file.category === key && file.status === 'COMPLETED').length} uploaded</strong>
              <label className="secondary-button photographer-file-button">{t('accountManager.publicUpload.chooseFiles')}<input type="file" accept={(limits.allowedExtensions || []).map((value) => `.${String(value).replace(/^\./, '')}`).join(',') || 'image/*'} multiple onChange={(event) => selectFiles(event, key)} disabled={readOnly} /></label>
              <label className="text-button photographer-file-button">{t('accountManager.publicUpload.chooseFolder')}<input type="file" accept={(limits.allowedExtensions || []).map((value) => `.${String(value).replace(/^\./, '')}`).join(',') || 'image/*'} multiple webkitdirectory="" onChange={(event) => selectFiles(event, key)} disabled={readOnly} /></label>
            </article>;
          })}
        </div>
        <p>{t('accountManager.publicUpload.privacyNotice')}</p>
      </section>
      {files.length ? (
        <section className="portal-panel">
          <div className="section-intro"><h2>{t('accountManager.publicUpload.uploadQueue')}</h2><p>{t('accountManager.publicUpload.overallProgress', { progress: overallProgress })}</p></div>
          <div className="summary-grid">
            <article className="summary-card"><span>{t('accountManager.status.READY')}</span><strong>{statusSummary.ready}</strong></article>
            <article className="summary-card"><span>{t('accountManager.status.UPLOADING')}</span><strong>{statusSummary.uploading}</strong></article>
            <article className="summary-card"><span>{t('accountManager.status.COMPLETED')}</span><strong>{completedCount}</strong></article>
            <article className="summary-card"><span>{t('accountManager.status.FAILED')}</span><strong>{statusSummary.failed}</strong></article>
          </div>
          <div className="activity-list">
            {files.map((item) => <article className="portal-card" key={item.localId}><strong dir="auto">{item.relativePath || item.file.name}</strong><p>{item.category}{' \u00b7 '}{Math.round(item.file.size / 1024 / 1024 * 10) / 10} MB{' \u00b7 '}{item.progress}%</p><AccountManagerStatus value={item.status} />{item.error ? <p className="message--warning">{item.error}</p> : null}<div className="studio-actions">{item.status === 'FAILED' && item.canUpload !== false ? <button className="text-button" type="button" onClick={() => uploadFile(item)}>{t('accountManager.actions.retry')}</button> : null}{item.status === 'UPLOADING' && item.uploadMode === 'resumable' ? <button className="text-button" type="button" onClick={() => pauseUpload(item)}>{t('accountManager.actions.pause')}</button> : null}{item.status === 'PAUSED' ? <button className="text-button" type="button" onClick={() => uploadFile(item)}>{t('accountManager.actions.resume')}</button> : null}{['UPLOADING', 'PAUSED'].includes(item.status) && item.uploadMode === 'resumable' ? <button className="text-button" type="button" onClick={() => cancelUpload(item)}>{t('accountManager.actions.cancel')}</button> : null}</div></article>)}
          </div>
          <div className="studio-actions">
            <button className="secondary-button" type="button" onClick={uploadReady} disabled={readOnly || !files.some((item) => item.canUpload !== false && ['READY', 'FAILED'].includes(item.status))}>{t('accountManager.publicUpload.startUpload')}</button>
            <button className="primary-button" type="button" onClick={finalize} disabled={!canSubmit || action.pending}>{context.changesRequested ? 'Resubmit Delivery' : 'Submit Photography Delivery'}</button>
          </div>
          <AccountManagerActionMessage error={action.error} success={action.success} />
        </section>
      ) : null}
    </main>
  );
}

export default PublicPhotographerUploadPage;
