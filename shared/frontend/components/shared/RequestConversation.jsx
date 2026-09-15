import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { deletePortalResource, getPortalResource, patchPortalResource, postPortalResource, resolveApiAssetUrl } from '../../services/api.js';
import { Avatar } from './Avatar.jsx';
import { EmptyState } from './EmptyState.jsx';

const FILE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'pdf', 'docx', 'xlsx', 'pptx', 'zip', 'mp4']);
const MAX_FILE_BYTES = 12 * 1024 * 1024;
const STATUS_OPTIONS = ['new', 'assigned', 'in_progress', 'waiting_for_information', 'ready_for_account_manager_review', 'changes_requested', 'approved', 'closed', 'cancelled'];

function label(value) {
  return String(value || '').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function enumLabel(t, prefix, value) {
  if (!value) return '';
  return t(`${prefix}.${String(value).toLowerCase()}`, { defaultValue: label(value) });
}
function time(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}
function fileSize(bytes) {
  if (!Number(bytes)) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function createClientMessageId() {
  return window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
function renderLinkedText(value) {
  const parts = String(value || '').split(/(https?:\/\/[^\s]+)/gi);
  return parts.map((part, index) => /^https?:\/\//i.test(part)
    ? <a key={`${part}-${index}`} href={part} target="_blank" rel="noreferrer">{part}</a>
    : part);
}
function readFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (event) => onProgress(event.lengthComputable ? Math.round((event.loaded / event.total) * 85) : 35);
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function RequestHeader({ conversation, employees, busy, onAssign, onStatus, onAddCollaborator, onRemoveParticipant }) {
  const { t } = useTranslation();
  const request = conversation.request;
  return (
    <header className="request-chat__header">
      <div className="request-chat__identity">
        <p className="eyebrow">{request.requestNumber}</p>
        <h3>{request.title}</h3>
        <span>{request.clientName || t('shared.conversation.studioRequest')}</span>
      </div>
      <div className="request-chat__facts">
        <span className={`request-chat__badge request-chat__badge--status request-chat__badge--${request.status}`}>{request.statusLabel}</span>
        <span className={`request-chat__badge request-chat__badge--priority-${request.priority}`}>{enumLabel(t, 'shared.conversation.priorities', request.priority)}</span>
        <span>{request.dueDate ? t('shared.conversation.dueOn', { date: time(request.dueDate) }) : t('shared.conversation.noDueDate')}</span>
        <span>{t('shared.conversation.assignedLabel', { name: conversation.participants.find((participant) => participant.memberRole === 'assigned_employee')?.name || t('shared.conversation.unassigned') })}</span>
      </div>
      <details className="request-chat__participants">
        <summary aria-label={t('shared.conversation.participantsAria', { count: conversation.participants.length })}>
          <span className="request-chat__avatar-stack" aria-hidden="true">
            {conversation.participants.slice(0, 4).map((participant) => <Avatar key={participant.id} name={participant.name} size={30} />)}
          </span>
          <span>{t('shared.conversation.participantsCount', { count: conversation.participants.length })}</span>
        </summary>
        <div className="request-chat__participant-menu">
          {conversation.participants.map((participant) => (
            <div key={participant.id}><Avatar name={participant.name} size={34} /><span><strong>{participant.name}</strong><small>{enumLabel(t, 'shared.conversation.memberRoles', participant.memberRole || participant.role)}</small></span>{conversation.canManage && participant.memberRole === 'collaborator' ? <button type="button" onClick={() => onRemoveParticipant(participant.id)}>{t('shared.conversation.remove')}</button> : null}</div>
          ))}
        </div>
      </details>
      {conversation.canManage || conversation.allowedStatusTransitions?.length ? (
        <div className="request-chat__management">
          {conversation.canManage && employees?.length ? (
            <label><span>{t('shared.conversation.assignedEmployee')}</span><select disabled={busy} value={request.assignedEmployeeId || ''} onChange={(event) => event.target.value && onAssign(event.target.value)}>
              <option value="">{t('shared.conversation.chooseEmployee')}</option>
              {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name || employee.email}</option>)}
            </select></label>
          ) : null}
          {conversation.canManage && employees?.length ? <label><span>{t('shared.conversation.addCollaborator')}</span><select disabled={busy} value="" onChange={(event) => event.target.value && onAddCollaborator(event.target.value)}><option value="">{t('shared.conversation.chooseEmployee')}</option>{employees.filter((employee) => !conversation.participants.some((participant) => String(participant.id) === String(employee.id))).map((employee) => <option key={employee.id} value={employee.id}>{employee.name || employee.email}</option>)}</select></label> : null}
          <label><span>{t('shared.conversation.status')}</span><select disabled={busy} value={request.status} onChange={(event) => onStatus(event.target.value)}>
            {[request.status, ...(conversation.allowedStatusTransitions || [])].filter((status, index, values) => values.indexOf(status) === index && STATUS_OPTIONS.includes(status)).map((status) => <option key={status} value={status}>{enumLabel(t, 'shared.conversation.statuses', status)}</option>)}
          </select></label>
        </div>
      ) : null}
    </header>
  );
}

function Attachment({ attachment }) {
  const { t } = useTranslation();
  const isImage = String(attachment.mimeType || '').startsWith('image/');
  return (
    <div className="request-chat__attachment">
      {isImage ? <img src={resolveApiAssetUrl(attachment.previewUrl)} alt="" loading="lazy" /> : <span className="request-chat__file-icon" aria-hidden="true">{String(attachment.originalName || '').split('.').pop()?.toUpperCase()}</span>}
      <span><strong>{attachment.originalName}</strong><small>{attachment.mimeType} · {fileSize(attachment.sizeBytes)}</small></span>
      <a href={resolveApiAssetUrl(attachment.previewUrl)} target="_blank" rel="noreferrer">{t('shared.conversation.preview')}</a>
      <a href={resolveApiAssetUrl(attachment.downloadUrl)}>{t('shared.conversation.download')}</a>
    </div>
  );
}

function Message({ message, grouped, onReply, onRetry }) {
  const { t } = useTranslation();
  if (['system', 'status_change', 'assignment'].includes(message.messageType)) {
    return <div className={`request-chat__system request-chat__system--${message.messageType}`} role="status"><span>{message.body}</span><time>{time(message.createdAt)}</time></div>;
  }
  return (
    <article id={`request-message-${message.id}`} className={`request-chat__message request-chat__message--${message.isMine ? 'mine' : 'other'} request-chat__message--role-${message.senderRole} ${grouped ? 'request-chat__message--grouped' : ''} ${message.deliveryState === 'failed' ? 'request-chat__message--failed' : ''}`}>
      {!grouped ? <Avatar name={message.senderName} size={34} /> : <span className="request-chat__avatar-spacer" />}
      <div className="request-chat__bubble">
        {!grouped ? <div className="request-chat__message-meta"><strong>{message.senderName}</strong><span>{t(`roles.${message.senderRole}`, { defaultValue: label(message.senderRole) })}</span></div> : null}
        {message.replyTo ? <blockquote><strong>{message.replyTo.senderName}</strong><span>{message.replyTo.body}</span></blockquote> : null}
        {message.body ? <p dir="auto">{renderLinkedText(message.body)}</p> : null}
        {message.attachments?.length ? <div className="request-chat__attachments">{message.attachments.map((attachment) => <Attachment key={attachment.id} attachment={attachment} />)}</div> : null}
        <footer><time>{time(message.createdAt)}</time><span>{enumLabel(t, 'shared.conversation.deliveryStates', message.deliveryState)}</span>{message.deliveryState === 'failed' ? <button type="button" onClick={() => onRetry(message)}>{t('shared.conversation.retry')}</button> : <button type="button" onClick={() => onReply(message)}>{t('shared.conversation.reply')}</button>}</footer>
      </div>
    </article>
  );
}

export function RequestConversation({ requestId, employees = [], className = '' }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState('');
  const [body, setBody] = useState(() => window.localStorage.getItem(`request-conversation-draft:${requestId}`) || '');
  const [replyTo, setReplyTo] = useState(null);
  const [files, setFiles] = useState([]);
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState('');
  const [newMessageCount, setNewMessageCount] = useState(0);
  const [unreadStartId, setUnreadStartId] = useState(null);
  const threadRef = useRef(null);
  const fileInputRef = useRef(null);
  const submittingRef = useRef(false);

  const isNearBottom = useCallback(() => {
    const node = threadRef.current;
    return !node || node.scrollHeight - node.scrollTop - node.clientHeight < 120;
  }, []);
  const scrollToBottom = useCallback((behavior = 'smooth') => {
    const node = threadRef.current;
    if (node) node.scrollTo({ top: node.scrollHeight, behavior });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [conversationResponse, messageResponse] = await Promise.all([
        getPortalResource(`studio-requests/${encodeURIComponent(requestId)}/conversation`, { forceRefresh: true }),
        getPortalResource(`studio-requests/${encodeURIComponent(requestId)}/messages?limit=30`, { forceRefresh: true })
      ]);
      const loaded = messageResponse.data?.items || [];
      setConversation(conversationResponse.data);
      setMessages(loaded);
      setCursor(messageResponse.data?.nextCursor || null);
      setUnreadStartId(loaded.find((message) => !message.isMine && !(message.readBy || []).map(String).includes(String(user?.id)))?.id || null);
      window.requestAnimationFrame(() => scrollToBottom('auto'));
      for (const message of loaded.filter((item) => !item.isMine && !(item.readBy || []).map(String).includes(String(user?.id)))) {
        void postPortalResource(`studio-requests/${encodeURIComponent(requestId)}/messages/${encodeURIComponent(message.id)}/read`, {});
      }
    } catch (requestError) {
      setError(requestError.message || t('shared.conversation.unableToLoad'));
    } finally {
      setLoading(false);
    }
  }, [requestId, scrollToBottom, t, user?.id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const targetId = new URLSearchParams(window.location.search).get('message');
    if (!targetId || !messages.some((message) => String(message.id) === String(targetId))) return;
    window.requestAnimationFrame(() => document.getElementById(`request-message-${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }, [messages]);
  useEffect(() => {
    window.localStorage.setItem(`request-conversation-draft:${requestId}`, body);
  }, [body, requestId]);

  useEffect(() => {
    if (!conversation) return undefined;
    const stream = new EventSource(resolveApiAssetUrl(`/api/studio-requests/${encodeURIComponent(requestId)}/events`), { withCredentials: true });
    const refreshConversation = () => getPortalResource(`studio-requests/${encodeURIComponent(requestId)}/conversation`, { forceRefresh: true }).then((response) => setConversation(response.data)).catch(() => {});
    const onMessage = (event) => {
      const payload = JSON.parse(event.data || '{}');
      if (!payload.message) return;
      const incoming = { ...payload.message, isMine: String(payload.message.senderId || '') === String(user?.id || '') };
      const nearBottom = isNearBottom();
      setMessages((current) => current.some((message) => String(message.id) === String(incoming.id)) ? current : [...current, incoming]);
      if (!incoming.isMine) void postPortalResource(`studio-requests/${encodeURIComponent(requestId)}/messages/${encodeURIComponent(incoming.id)}/read`, {});
      if (nearBottom) window.requestAnimationFrame(() => scrollToBottom());
      else setNewMessageCount((count) => count + 1);
    };
    const onRead = (event) => {
      const payload = JSON.parse(event.data || '{}');
      setMessages((current) => current.map((message) => String(message.id) === String(payload.messageId) ? { ...message, deliveryState: 'read' } : message));
    };
    stream.addEventListener('message.created', onMessage);
    stream.addEventListener('message.read', onRead);
    stream.addEventListener('message.delivered', (event) => {
      const payload = JSON.parse(event.data || '{}');
      setMessages((current) => current.map((message) => String(message.id) === String(payload.messageId) && message.deliveryState !== 'read' ? { ...message, deliveryState: 'delivered' } : message));
    });
    stream.addEventListener('request.status_changed', (event) => { refreshConversation(); onMessage(event); });
    ['request.assigned', 'request.reassigned', 'request.closed', 'request.reopened', 'conversation.member_added', 'conversation.member_removed'].forEach((name) => stream.addEventListener(name, refreshConversation));
    stream.addEventListener('conversation.system_message', onMessage);
    stream.onerror = () => { /* EventSource reconnects automatically. */ };
    return () => stream.close();
  }, [conversation?.id, isNearBottom, requestId, scrollToBottom]);

  async function loadOlder() {
    if (!cursor || loadingOlder) return;
    const node = threadRef.current;
    const previousHeight = node?.scrollHeight || 0;
    setLoadingOlder(true);
    try {
      const response = await getPortalResource(`studio-requests/${encodeURIComponent(requestId)}/messages?limit=30&cursor=${encodeURIComponent(cursor)}`, { forceRefresh: true });
      setMessages((current) => [...(response.data?.items || []), ...current]);
      setCursor(response.data?.nextCursor || null);
      window.requestAnimationFrame(() => { if (node) node.scrollTop = node.scrollHeight - previousHeight; });
    } catch (requestError) { setActionError(requestError.message); }
    finally { setLoadingOlder(false); }
  }

  function chooseFiles(event) {
    const selected = Array.from(event.target.files || []).map((file) => {
      const ext = file.name.split('.').pop()?.toLowerCase();
      const validationError = !FILE_EXTENSIONS.has(ext) ? t('shared.conversation.fileTypeNotAllowed') : file.size > MAX_FILE_BYTES ? t('shared.conversation.fileTooLarge') : '';
      return { id: createClientMessageId(), file, progress: 0, status: validationError ? 'failed' : 'ready', error: validationError };
    });
    setFiles((current) => [...current, ...selected]);
    event.target.value = '';
  }

  async function uploadOne(entry) {
    setFiles((current) => current.map((item) => item.id === entry.id ? { ...item, status: 'uploading', error: '' } : item));
    try {
      const contentBase64 = await readFile(entry.file, (progress) => setFiles((current) => current.map((item) => item.id === entry.id ? { ...item, progress } : item)));
      const response = await postPortalResource(`studio-requests/${encodeURIComponent(requestId)}/attachments`, { fileName: entry.file.name, mimeType: entry.file.type || 'application/octet-stream', contentBase64 });
      setFiles((current) => current.map((item) => item.id === entry.id ? { ...item, status: 'uploaded', progress: 100, attachment: response.data } : item));
      return response.data.id;
    } catch (uploadError) {
      setFiles((current) => current.map((item) => item.id === entry.id ? { ...item, status: 'failed', error: uploadError.message } : item));
      throw uploadError;
    }
  }

  async function sendMessage(event, retryMessage = null) {
    event?.preventDefault?.();
    if (submittingRef.current) return;
    const text = String(retryMessage?.body ?? body).trim();
    const pendingFileIds = retryMessage?.pendingFileIds || files.filter((item) => ['ready', 'uploaded'].includes(item.status)).map((item) => item.id);
    const pendingFiles = files.filter((item) => pendingFileIds.includes(item.id));
    if (retryMessage && pendingFiles.some((item) => item.status === 'failed')) {
      setActionError(t('shared.conversation.retryAttachmentFirst'));
      return;
    }
    const uploadable = pendingFiles.filter((item) => ['ready', 'uploaded'].includes(item.status));
    const retainedAttachmentIds = retryMessage?.retryAttachmentIds || [];
    if (!text && !uploadable.length && !retainedAttachmentIds.length) return;
    submittingRef.current = true;
    setSending(true);
    setActionError('');
    const clientMessageId = retryMessage?.clientMessageId || createClientMessageId();
    const optimisticId = retryMessage?.id || `pending:${clientMessageId}`;
    if (!retryMessage) setMessages((current) => [...current, { id: optimisticId, clientMessageId, senderId: user?.id, senderName: user?.name || user?.email, senderRole: user?.role, isMine: true, messageType: 'text', body: text, replyTo: replyTo ? { id: replyTo.id, body: replyTo.body, senderName: replyTo.senderName } : null, attachments: [], pendingFileIds, retryAttachmentIds: [], deliveryState: 'sending', createdAt: new Date().toISOString() }]);
    else setMessages((current) => current.map((message) => message.id === retryMessage.id ? { ...message, deliveryState: 'sending' } : message));
    window.requestAnimationFrame(() => scrollToBottom());
    const attachmentIds = [...retainedAttachmentIds];
    try {
      for (const entry of uploadable) attachmentIds.push(entry.attachment?.id || await uploadOne(entry));
      const uniqueAttachmentIds = [...new Set(attachmentIds)];
      const response = await postPortalResource(`studio-requests/${encodeURIComponent(requestId)}/messages`, { body: text, replyToMessageId: retryMessage?.replyToMessageId || retryMessage?.replyTo?.id || replyTo?.id || null, attachmentIds: uniqueAttachmentIds, clientMessageId });
      setMessages((current) => {
        const replaced = current.map((message) => message.id === optimisticId ? response.data : message);
        return [...new Map(replaced.map((message) => [String(message.id), message])).values()];
      });
      if (!retryMessage) { setBody(''); setReplyTo(null); setFiles([]); window.localStorage.removeItem(`request-conversation-draft:${requestId}`); }
      else setFiles((current) => current.filter((entry) => !pendingFileIds.includes(entry.id)));
    } catch (sendError) {
      setMessages((current) => current.map((message) => message.id === optimisticId ? { ...message, pendingFileIds, retryAttachmentIds: [...new Set(attachmentIds)], deliveryState: 'failed', failureReason: sendError.message } : message));
      setActionError(sendError.message || t('shared.conversation.messageSendFailed'));
    } finally {
      submittingRef.current = false;
      setSending(false);
    }
  }

  async function assign(employeeId) {
    setSending(true); setActionError('');
    try {
      const action = conversation.request.assignedEmployeeId ? 'reassign' : 'assign';
      const response = await postPortalResource(`studio-requests/${encodeURIComponent(requestId)}/${action}`, { employeeId });
      setConversation(response.data);
    } catch (requestError) { setActionError(requestError.message); }
    finally { setSending(false); }
  }
  async function setStatus(status) {
    setSending(true); setActionError('');
    try {
      const endpoint = status === 'closed' ? 'close' : conversation.request.status === 'closed' ? 'reopen' : null;
      const response = endpoint
        ? await postPortalResource(`studio-requests/${encodeURIComponent(requestId)}/${endpoint}`, {})
        : await patchPortalResource(`studio-requests/${encodeURIComponent(requestId)}/status`, { status });
      setConversation(response.data);
    } catch (requestError) { setActionError(requestError.message); }
    finally { setSending(false); }
  }
  async function addCollaborator(employeeId) {
    setSending(true); setActionError('');
    try { setConversation((await postPortalResource(`studio-requests/${encodeURIComponent(requestId)}/collaborators`, { employeeId })).data); }
    catch (requestError) { setActionError(requestError.message); }
    finally { setSending(false); }
  }
  async function removeParticipant(employeeId) {
    setSending(true); setActionError('');
    try { setConversation((await deletePortalResource(`studio-requests/${encodeURIComponent(requestId)}/collaborators/${encodeURIComponent(employeeId)}`)).data); }
    catch (requestError) { setActionError(requestError.message); }
    finally { setSending(false); }
  }

  const groupedMessages = useMemo(() => messages.map((message, index) => ({ message, grouped: index > 0 && messages[index - 1].senderId && String(messages[index - 1].senderId) === String(message.senderId) && message.messageType === messages[index - 1].messageType && new Date(message.createdAt) - new Date(messages[index - 1].createdAt) < 5 * 60_000 })), [messages]);

  if (loading && !conversation) return <section className={`request-chat request-chat--loading ${className}`} aria-busy="true"><div className="request-chat__skeleton request-chat__skeleton--header" /><div className="request-chat__skeleton" /><div className="request-chat__skeleton request-chat__skeleton--short" /></section>;
  if (error && !conversation) return <section className={`request-chat ${className}`}><EmptyState title={t('shared.conversation.unableToLoad')} message={error} /><button className="secondary-button" type="button" onClick={load}>{t('shared.conversation.retry')}</button></section>;
  if (!conversation) return null;

  return (
    <section className={`request-chat ${className}`} aria-label={t('shared.conversation.conversationAria', { requestNumber: conversation.request.requestNumber })}>
      <RequestHeader conversation={conversation} employees={employees} busy={sending} onAssign={assign} onStatus={setStatus} onAddCollaborator={addCollaborator} onRemoveParticipant={removeParticipant} />
      <div className="request-chat__thread" ref={threadRef} onScroll={(event) => { if (event.currentTarget.scrollTop < 80) void loadOlder(); if (isNearBottom()) setNewMessageCount(0); }}>
        {loadingOlder ? <div className="request-chat__loading-older">{t('shared.conversation.loadingOlder')}</div> : null}
        {!cursor && messages.length ? <div className="request-chat__timeline-start">{t('shared.conversation.conversationStarted')}</div> : null}
        {!messages.length ? <EmptyState title={t('shared.conversation.noMessagesTitle')} message={t('shared.conversation.noMessagesMessage')} /> : groupedMessages.map(({ message, grouped }) => (
          <div key={message.id}>
            {String(message.id) === String(unreadStartId) ? <div className="request-chat__unread-divider"><span>{t('shared.conversation.unreadMessages')}</span></div> : null}
            <Message message={message} grouped={grouped} onReply={setReplyTo} onRetry={(failed) => sendMessage(null, failed)} />
          </div>
        ))}
      </div>
      {newMessageCount ? <button className="request-chat__new-messages" type="button" onClick={() => { scrollToBottom(); setNewMessageCount(0); }}>{t('shared.conversation.newMessageCount', { count: newMessageCount })} ↓</button> : null}
      {conversation.readOnly ? <div className="request-chat__read-only"><strong>{t('shared.conversation.readOnlyTitle')}</strong><span>{t('shared.conversation.readOnlyMessage')}</span></div> : (
        <form className="request-chat__composer" onSubmit={sendMessage}>
          {replyTo ? <div className="request-chat__reply-preview"><span><strong>{t('shared.conversation.replyingTo', { name: replyTo.senderName })}</strong>{replyTo.body}</span><button type="button" onClick={() => setReplyTo(null)} aria-label={t('shared.conversation.cancelReplyAria')}>×</button></div> : null}
          {files.length ? <div className="request-chat__upload-list">{files.map((entry) => <div key={entry.id} className={`request-chat__upload request-chat__upload--${entry.status}`}><span><strong>{entry.file.name}</strong><small>{fileSize(entry.file.size)}{entry.error ? ` · ${entry.error}` : ''}</small></span><progress max="100" value={entry.progress} />{entry.status === 'failed' && !entry.error?.includes('type') && !entry.error?.includes('larger') ? <button type="button" onClick={() => uploadOne(entry)}>{t('shared.conversation.retry')}</button> : null}<button type="button" onClick={() => setFiles((current) => current.filter((item) => item.id !== entry.id))} aria-label={t('shared.conversation.removeFileAria', { fileName: entry.file.name })}>×</button></div>)}</div> : null}
          <div className="request-chat__composer-row">
            <input ref={fileInputRef} className="sr-only" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.pdf,.docx,.xlsx,.pptx,.zip,.mp4" onChange={chooseFiles} />
            <button className="request-chat__attach" type="button" onClick={() => fileInputRef.current?.click()} aria-label={t('shared.conversation.attachFilesAria')}>＋<span>{t('shared.conversation.attach')}</span></button>
            <label><span className="sr-only">{t('shared.conversation.messageSrLabel')}</span><textarea rows="1" dir="auto" value={body} onChange={(event) => setBody(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendMessage(event); } }} placeholder={t('shared.conversation.writeMessagePlaceholder')} /></label>
            <button className="primary-button request-chat__send" type="submit" disabled={sending || (!body.trim() && !files.some((file) => ['ready', 'uploaded'].includes(file.status)))}>{sending ? t('shared.conversation.sending') : t('shared.conversation.send')} <span aria-hidden="true">→</span></button>
          </div>
          {actionError ? <p className="request-chat__error" role="alert">{actionError}</p> : null}
          <small className="request-chat__keyboard-hint">{t('shared.conversation.keyboardHint')}</small>
        </form>
      )}
    </section>
  );
}
