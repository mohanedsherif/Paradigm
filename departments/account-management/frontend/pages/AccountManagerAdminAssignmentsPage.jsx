import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { readStoredImageFile } from '@shared/utils/imageUpload.js';
import { accountManagerAdminApi, adminItems } from '../services/accountManagerAdminApi.js';
import { AdminActionMessage, AdminPage, AdminResourceState, AdminStatus, useAdminAction, useAdminResource } from '../components/AccountManagerAdminUi.jsx';

const clientBlank = { name: '', clientCode: '', companyName: '', logoUrl: '', industry: '', taxId: '', documents: [], primaryContactName: '', primaryContactEmail: '', primaryContactPhone: '', secondaryContactName: '', secondaryContactEmail: '', secondaryContactPhone: '', website: '', country: '', city: '', address: '', notes: '', status: 'active' };
const eventBlank = { clientId: '', name: '', type: 'conference', venue: '', city: '', startDate: '', startTime: '', endDate: '', endTime: '', submissionDate: '', description: '', status: 'upcoming', accountManagerId: '', notes: '' };
const documentTypes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
const maxDocumentBytes = 5 * 1024 * 1024;
const documentMimeByExtension = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};
const human = (value) => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
const humanDate = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: value.includes('T') ? 'numeric' : undefined, minute: value.includes('T') ? '2-digit' : undefined }).format(date);
};

function Field({ label, required, children }) {
  return <label className="field"><span>{label}</span>{children || <input required={required} />}</label>;
}

function Drawer({ title, onClose, children }) {
  return (
    <div className="admin-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside className="admin-management-drawer" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <header><div><p className="eyebrow">Account Manager Admin</p><h3>{title}</h3></div><button type="button" className="text-button" onClick={onClose}>Close</button></header>
        {children}
      </aside>
    </div>
  );
}

function readClientDocumentFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve(null);
      return;
    }
    const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    const mimeType = file.type || documentMimeByExtension[extension] || '';
    if (!documentTypes.has(mimeType)) {
      reject(new Error(`${file.name} must be a PDF, image, Word, or Excel document.`));
      return;
    }
    if (file.size > maxDocumentBytes) {
      reject(new Error(`${file.name} must be smaller than 5 MB.`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      const dataUrl = rawDataUrl.replace(/^data:[^;]*;base64,/i, `data:${mimeType};base64,`);
      resolve({
        id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${file.name}`,
        name: file.name,
        mimeType,
        size: file.size,
        dataUrl,
        uploadedAt: new Date().toISOString()
      });
    };
    reader.onerror = () => reject(new Error(`${file.name} could not be read.`));
    reader.readAsDataURL(file);
  });
}

export function AccountManagerAdminAssignmentsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const action = useAdminAction();
  const assignments = useAdminResource(() => accountManagerAdminApi.assignments({ pageSize: 100 }), 'assignments-v2');
  const team = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), 'assignment-team-v2');
  const clients = useAdminResource(() => accountManagerAdminApi.clients({ pageSize: 100 }), 'assignment-clients-v2');
  const events = useAdminResource(() => accountManagerAdminApi.events({ pageSize: 100 }), 'assignment-events-v2');
  const [tab, setTab] = useState('clients');
  const [kind, setKind] = useState('client');
  const [clientId, setClientId] = useState('');
  const [eventId, setEventId] = useState('');
  const [accountManagerId, setAccountManagerId] = useState('');
  const [reason, setReason] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [manager, setManager] = useState('');
  const [drawer, setDrawer] = useState('');
  const [editing, setEditing] = useState(null);
  const [clientForm, setClientForm] = useState(clientBlank);
  const [clientImageError, setClientImageError] = useState('');
  const [clientDocumentError, setClientDocumentError] = useState('');
  const [eventForm, setEventForm] = useState(eventBlank);
  const managers = adminItems(team.data);
  const clientRows = adminItems(clients.data);
  const eventRows = adminItems(events.data);
  const historyRows = adminItems(assignments.data);
  const selectedClient = clientRows.find((item) => String(item.id) === String(clientId));
  const selectedEvent = eventRows.find((item) => String(item.id) === String(eventId));
  const selected = kind === 'client' ? selectedClient : selectedEvent;
  const eventChoices = clientId ? eventRows.filter((item) => String(item.clientId) === String(clientId)) : eventRows;
  const overview = useMemo(() => [
    ['Total Clients', clientRows.length, '+ managed accounts'],
    ['Active Events', eventRows.filter((item) => !['completed', 'cancelled', 'archived'].includes(String(item.status))).length, 'Current delivery load'],
    ['Unassigned Events', eventRows.filter((item) => !item.accountManagerUserId).length, 'Need owner'],
    ['Account Managers', managers.length, 'Available team']
  ], [clientRows, eventRows, managers]);

  const filteredClients = clientRows.filter((client) => {
    const haystack = [client.name, client.clientCode, client.companyName, client.industry, client.taxId, client.primaryContactName, client.accountManagerName].join(' ').toLowerCase();
    return (!search || haystack.includes(search.toLowerCase())) && (!status || client.status === status) && (!manager || String(client.accountManagerUserId || '') === String(manager));
  });
  const filteredEvents = eventRows.filter((eventItem) => {
    const haystack = [eventItem.name, eventItem.eventCode, eventItem.clientName, eventItem.venue, eventItem.city, eventItem.accountManagerName].join(' ').toLowerCase();
    return (!search || haystack.includes(search.toLowerCase())) && (!status || eventItem.status === status) && (!manager || String(eventItem.accountManagerUserId || '') === String(manager));
  });

  function refreshAll() {
    assignments.retry();
    clients.retry();
    events.retry();
    team.retry();
  }

  function openClient(item = null) {
    setEditing(item);
    setClientImageError('');
    setClientDocumentError('');
    setClientForm(item ? { ...clientBlank, ...item, documents: Array.isArray(item.documents) ? item.documents : [] } : clientBlank);
    setDrawer('client');
  }

  function openEvent(item = null, defaults = {}) {
    setEditing(item);
    setEventForm(item ? { ...eventBlank, ...item, accountManagerId: item.accountManagerUserId || '' } : { ...eventBlank, clientId: defaults.clientId || clientId || '' });
    setDrawer('event');
  }

  async function saveClient(event) {
    event.preventDefault();
    const result = await action.run(() => editing ? accountManagerAdminApi.updateClient(editing.id, clientForm) : accountManagerAdminApi.createClient(clientForm), editing ? 'Client updated successfully' : 'Client created successfully');
    if (result) { setDrawer(''); setEditing(null); refreshAll(); }
  }

  async function updateClientImage(file) {
    setClientImageError('');
    try {
      const logoUrl = await readStoredImageFile(file, 'Client image');
      setClientForm((current) => ({ ...current, logoUrl }));
    } catch (fileError) {
      setClientImageError(fileError.message);
    }
  }

  async function addClientDocuments(files) {
    setClientDocumentError('');
    try {
      const documents = (await Promise.all(Array.from(files || []).map(readClientDocumentFile))).filter(Boolean);
      setClientForm((current) => ({ ...current, documents: [...(current.documents || []), ...documents] }));
    } catch (fileError) {
      setClientDocumentError(fileError.message);
    }
  }

  function removeClientDocument(documentId) {
    setClientForm((current) => ({ ...current, documents: (current.documents || []).filter((documentItem) => documentItem.id !== documentId) }));
  }

  async function saveEvent(event) {
    event.preventDefault();
    const { accountManagerId: _accountManagerId, ...eventPatch } = eventForm;
    const result = await action.run(() => editing ? accountManagerAdminApi.updateEvent(editing.id, eventPatch) : accountManagerAdminApi.createEvent(eventForm), editing ? 'Event updated successfully' : 'Event created successfully');
    if (result) { setDrawer(''); setEditing(null); refreshAll(); }
  }

  async function submitAssignment(event) {
    event.preventDefault();
    const targetId = kind === 'client' ? clientId : eventId;
    const currentOwner = selected?.accountManagerUserId || selected?.primaryAccountManagerId;
    const reassign = Boolean(currentOwner && String(currentOwner) !== String(accountManagerId));
    if (reassign && !reason.trim()) return action.run(() => Promise.reject(new Error('A reassignment reason is required.')));
    if (reassign && !window.confirm(`Reassign ${selected?.name || 'this record'}?`)) return;
    const result = await action.run(() => kind === 'client' ? accountManagerAdminApi.assignClient(targetId, { accountManagerId, reason }, reassign) : accountManagerAdminApi.assignEvent(targetId, { accountManagerId, reason }, reassign), t('accountManagerAdmin.messages.assignmentUpdated'));
    if (result) { setReason(''); refreshAll(); }
  }

  async function archive(type, item) {
    if (!window.confirm(`Archive ${item.name}? Historical data will remain available.`)) return;
    const result = await action.run(() => type === 'client' ? accountManagerAdminApi.archiveClient(item.id, { reason: 'Archived from management page.' }) : accountManagerAdminApi.archiveEvent(item.id, { reason: 'Archived from management page.' }), `${type === 'client' ? 'Client' : 'Event'} archived successfully`);
    if (result) refreshAll();
  }

  async function retryOneDrive(item) {
    const result = await action.run(() => accountManagerAdminApi.retryEventOneDrive(item.id), 'OneDrive setup retried');
    if (result) refreshAll();
  }

  return (
    <AdminPage title="Client & Event Assignments" description="Create clients and events, assign ownership, reassign managers, and review assignment history." actions={<><button className="primary-button" type="button" onClick={() => openClient()}>+ Create Client</button><button className="primary-button" data-tour="create-event" type="button" onClick={() => openEvent()}>+ Create Event</button><button className="secondary-button" type="button" onClick={() => setTab('history')}>Assignment History</button></>}>
      <AdminActionMessage action={action} />
      <section className="portal-card-grid account-manager-admin-summary">{overview.map(([label, value, note]) => <article className="portal-card" key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></article>)}</section>

      <form className="portal-panel admin-assignment-studio-form" onSubmit={submitAssignment}>
        <div className="section-intro"><h3>Client & Event Assignment</h3><p>Assign a client default manager or override a single event owner.</p></div>
        <Field label="View"><select value={kind} onChange={(event) => { setKind(event.target.value); setClientId(''); setEventId(''); }}><option value="client">Client</option><option value="event">Event</option></select></Field>
        <Field label="Client"><select required value={clientId} onChange={(event) => { setClientId(event.target.value); setEventId(''); }}><option value="">Select client</option>{clientRows.map((client) => <option value={client.id} key={client.id}>{client.name}</option>)}</select></Field>
        {kind === 'event' ? <Field label="Event"><select required value={eventId} onChange={(event) => setEventId(event.target.value)}><option value="">Select event</option>{eventChoices.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field> : null}
        <Field label="Current Account Manager"><input value={selected?.accountManagerName || 'Unassigned'} readOnly /></Field>
        <Field label="Assigned Account Manager"><select required value={accountManagerId} onChange={(event) => setAccountManagerId(event.target.value)}><option value="">Select manager</option>{managers.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></Field>
        <label className="field admin-assignment-reason"><span>Reason</span><input required={Boolean(selected?.accountManagerUserId)} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <button className="primary-button" disabled={action.pending} type="submit">{action.pending ? 'Assigning...' : selected?.accountManagerUserId ? 'Reassign' : 'Assign'}</button>
      </form>

      <section className="portal-panel admin-management-panel">
        <div className="admin-view-tabs"><button type="button" className={tab === 'clients' ? 'active' : ''} onClick={() => setTab('clients')}>Clients {clientRows.length}</button><button type="button" className={tab === 'events' ? 'active' : ''} onClick={() => setTab('events')}>Events {eventRows.length}</button><button type="button" className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>Assignment History</button></div>
        <form className="admin-filter-bar" onSubmit={(event) => event.preventDefault()}><Field label="Search"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tab === 'events' ? 'Search event name, client, location or event code...' : 'Search clients...'} /></Field><Field label="Status"><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All</option>{['active', 'inactive', 'draft', 'upcoming', 'in_progress', 'completed', 'cancelled', 'archived'].map((value) => <option value={value} key={value}>{human(value)}</option>)}</select></Field><Field label="Account Manager"><select value={manager} onChange={(event) => setManager(event.target.value)}><option value="">All</option>{managers.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></Field></form>

        {tab === 'clients' ? <div className="portal-table-wrap"><table className="portal-table admin-management-table"><thead><tr><th>Status</th><th>Brand</th><th>Client Code</th><th>Client Name</th><th>Industry</th><th>Tax ID</th><th>Account Manager</th><th>Active Events</th><th>Created</th><th>Actions</th></tr></thead><tbody>{filteredClients.length ? filteredClients.map((client) => <tr key={client.id}><td><AdminStatus value={client.status} /></td><td><span className="client-logo-cell">{client.logoUrl ? <img src={client.logoUrl} alt="" /> : (client.name || '?').slice(0, 2).toUpperCase()}</span></td><td>{client.clientCode}</td><td><strong>{client.name}</strong><span>{client.companyName}</span></td><td>{client.industry || '-'}</td><td>{client.taxId || '-'}</td><td>{client.accountManagerName || 'Unassigned'}</td><td>{client.activeEvents || 0}</td><td>{humanDate(client.createdAt)}</td><td><div className="admin-row-actions"><button type="button" onClick={() => navigate(`/account-manager-admin/clients/${encodeURIComponent(client.id)}`)}>View</button><button type="button" onClick={() => openClient(client)}>Edit</button><button type="button" onClick={() => { setKind('client'); setClientId(client.id); }}>Assign</button><button type="button" onClick={() => openEvent(null, { clientId: client.id })}>Create Event</button><button type="button" onClick={() => archive('client', client)}>Archive</button></div></td></tr>) : <tr><td colSpan="10">No clients yet. Create your first client to start managing events and assignments.</td></tr>}</tbody></table></div> : null}
        {tab === 'events' ? <div className="portal-table-wrap"><table className="portal-table admin-management-table"><thead><tr><th>Status</th><th>Event Code</th><th>Event</th><th>Client</th><th>Location</th><th>Event Date</th><th>Account Manager</th><th>OneDrive</th><th>Actions</th></tr></thead><tbody>{filteredEvents.length ? filteredEvents.map((item) => <tr key={item.id}><td><AdminStatus value={item.status} /></td><td>{item.eventCode}</td><td><strong>{item.name}</strong><span>{human(item.type)}</span></td><td>{item.clientName || '-'}</td><td>{item.city || item.venue || '-'}</td><td>{humanDate(item.startDate)}</td><td>{item.accountManagerName || 'Unassigned'}</td><td><AdminStatus value={item.oneDriveStatus} /></td><td><div className="admin-row-actions"><button type="button" onClick={() => openEvent(item)}>Edit</button><button type="button" onClick={() => { setKind('event'); setClientId(item.clientId); setEventId(item.id); }}>Assign</button>{item.oneDriveFolderUrl ? <a href={item.oneDriveFolderUrl} target="_blank" rel="noreferrer">Open OneDrive</a> : null}{String(item.oneDriveStatus).includes('failed') ? <button type="button" onClick={() => retryOneDrive(item)}>Retry OneDrive</button> : null}<button type="button" onClick={() => archive('event', item)}>Archive</button></div></td></tr>) : <tr><td colSpan="9">No events found. Create an event for one of your clients.</td></tr>}</tbody></table></div> : null}
        {tab === 'history' ? <AdminResourceState resource={assignments} emptyMessage={t('accountManagerAdmin.states.assignmentEmpty')}><div className="portal-table-wrap"><table className="portal-table admin-management-table"><thead><tr><th>Status</th><th>Type</th><th>Client</th><th>Event</th><th>Account Manager</th><th>Assigned At</th><th>Ended At</th><th>Assigned By</th><th>Reason</th></tr></thead><tbody>{historyRows.length ? historyRows.map((item) => <tr key={item.id}><td><AdminStatus value={item.status} /></td><td>{human(item.assignmentType || (item.eventId ? 'event' : 'client'))}</td><td>{item.clientName || '-'}</td><td>{item.eventName || '-'}</td><td>{item.accountManagerName || '-'}</td><td>{humanDate(item.assignedAt)}</td><td>{item.endedAt ? humanDate(item.endedAt) : '-'}</td><td>{item.assignedByName || item.assignedBy || '-'}</td><td>{item.reason || '-'}</td></tr>) : <tr><td colSpan="9">No assignment history yet.</td></tr>}</tbody></table></div></AdminResourceState> : null}
      </section>

      {drawer === 'client' ? (
        <Drawer title={editing ? 'Edit Client' : 'Create Client'} onClose={() => setDrawer('')}>
          <form className="admin-management-form" onSubmit={saveClient}>
            <div className="image-upload-field field--wide">
              <span>Brand image</span>
              <div className="image-upload-field__row">
                <div className="image-upload-field__preview">{clientForm.logoUrl ? <img src={clientForm.logoUrl} alt="" /> : <span>{(clientForm.name || 'BR').slice(0, 2).toUpperCase()}</span>}</div>
                <div>
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => updateClientImage(event.target.files?.[0])} />
                  {clientForm.logoUrl ? <button type="button" className="text-button" onClick={() => setClientForm({ ...clientForm, logoUrl: '', logo: '' })}>Remove image</button> : null}
                  {clientImageError ? <small className="message--warning">{clientImageError}</small> : <small>PNG, JPG, WEBP, or GIF under 1 MB.</small>}
                </div>
              </div>
            </div>
            {['name', 'clientCode', 'companyName', 'industry', 'taxId', 'primaryContactName', 'primaryContactEmail', 'primaryContactPhone', 'secondaryContactName', 'secondaryContactEmail', 'secondaryContactPhone', 'website', 'country', 'city', 'address'].map((field) => <Field label={field === 'taxId' ? 'Tax ID' : human(field)} key={field} required={field === 'name'}><input required={field === 'name'} value={clientForm[field] || ''} onChange={(event) => setClientForm({ ...clientForm, [field]: event.target.value })} /></Field>)}
            <div className="document-upload-field field--wide">
              <span>Documents</span>
              <input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,image/png,image/jpeg,image/webp" onChange={(event) => addClientDocuments(event.target.files)} />
              {clientDocumentError ? <small className="message--warning">{clientDocumentError}</small> : <small>PDF, images, Word, or Excel files under 5 MB each.</small>}
              {(clientForm.documents || []).length ? (
                <ul className="document-upload-field__list">
                  {(clientForm.documents || []).map((documentItem) => (
                    <li key={documentItem.id || documentItem.name}>
                      <span>{documentItem.name}</span>
                      <small>{Math.max(1, Math.round(Number(documentItem.size || 0) / 1024))} KB</small>
                      {documentItem.dataUrl ? <a className="text-button" href={documentItem.dataUrl} download={documentItem.name}>Download</a> : null}
                      <button type="button" className="text-button" onClick={() => removeClientDocument(documentItem.id)}>Remove</button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <Field label="Status"><select value={clientForm.status} onChange={(event) => setClientForm({ ...clientForm, status: event.target.value })}>{['active', 'inactive', 'archived'].map((value) => <option value={value} key={value}>{human(value)}</option>)}</select></Field>
            <label className="field field--wide"><span>Notes</span><textarea rows="4" value={clientForm.notes || ''} onChange={(event) => setClientForm({ ...clientForm, notes: event.target.value })} /></label>
            <footer><button type="button" className="secondary-button" onClick={() => setDrawer('')}>Cancel</button><button className="primary-button" disabled={action.pending} type="submit">{action.pending ? 'Saving...' : editing ? 'Save Client' : 'Create Client'}</button></footer>
          </form>
        </Drawer>
      ) : null}
      {drawer === 'event' ? <Drawer title={editing ? 'Edit Event' : 'Create Event'} onClose={() => setDrawer('')}><form className="admin-management-form" onSubmit={saveEvent}><Field label="Client"><select required value={eventForm.clientId} onChange={(event) => setEventForm({ ...eventForm, clientId: event.target.value })}><option value="">Select client</option>{clientRows.map((client) => <option value={client.id} key={client.id}>{client.name}</option>)}</select></Field>{['name', 'type', 'venue', 'city', 'startDate', 'startTime', 'endDate', 'endTime', 'submissionDate'].map((field) => <Field label={human(field)} key={field}><input required={['name', 'venue', 'startDate'].includes(field)} type={field.toLowerCase().includes('date') ? 'date' : field.toLowerCase().includes('time') ? 'time' : 'text'} value={eventForm[field] || ''} onChange={(event) => setEventForm({ ...eventForm, [field]: event.target.value })} /></Field>)}<Field label="Status"><select value={eventForm.status} onChange={(event) => setEventForm({ ...eventForm, status: event.target.value })}>{['draft', 'upcoming', 'in_progress', 'completed', 'cancelled', 'archived'].map((value) => <option value={value} key={value}>{human(value)}</option>)}</select></Field>{!editing ? <Field label="Assigned Account Manager"><select value={eventForm.accountManagerId || ''} onChange={(event) => setEventForm({ ...eventForm, accountManagerId: event.target.value })}><option value="">Use client default</option>{managers.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></Field> : null}<label className="field field--wide"><span>Description</span><textarea rows="3" value={eventForm.description || ''} onChange={(event) => setEventForm({ ...eventForm, description: event.target.value })} /></label><label className="field field--wide"><span>Notes</span><textarea rows="3" value={eventForm.notes || ''} onChange={(event) => setEventForm({ ...eventForm, notes: event.target.value })} /></label><footer><button type="button" className="secondary-button" onClick={() => setDrawer('')}>Cancel</button><button className="primary-button" disabled={action.pending} type="submit">{action.pending ? 'Saving...' : editing ? 'Save Event' : 'Create Event'}</button></footer></form></Drawer> : null}
    </AdminPage>
  );
}
