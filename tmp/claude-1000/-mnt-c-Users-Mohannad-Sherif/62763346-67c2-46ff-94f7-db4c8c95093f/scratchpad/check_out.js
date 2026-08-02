import { jsx, jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { accountManagerApi, asAccountManagerList } from "../services/accountManagerApi.js";
import {
  AccountManagerActionMessage,
  AccountManagerField,
  AccountManagerLink,
  AccountManagerPage,
  AccountManagerPermissionBoundary,
  AccountManagerResourceState,
  AccountManagerSection,
  AccountManagerStatus,
  AccountManagerSummary,
  AccountManagerTable,
  formatAccountManagerDate,
  useAccountManagerAction,
  useAccountManagerResource
} from "../components/AccountManagerUi.jsx";
const requestTypes = ["IMAGE_SELECTION", "IMAGE_EDITING", "METADATA_CORRECTION", "PR_PACKAGE", "PROPOSAL_MEDIA", "SOCIAL_MEDIA_EXPORT", "WEBSITE_EXPORT", "PRESS_EXPORT", "PHOTO_UPDATE", "MISSING_MEDIA_SEARCH", "RE_CATEGORIZATION", "URGENT_CLIENT_REQUEST", "OTHER"];
function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes >= 1024 ** 3) return `${Math.round(bytes / 1024 ** 3 * 10) / 10} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2 * 10) / 10} MB`;
  return `${bytes} B`;
}
function normalizePublicLink(link) {
  return String(link || "").replace("/photographer-upload/", "/photographer/task/");
}
export function AccountManagerStudioRequestsPage({ requestId, create = false }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const action = useAccountManagerAction();
  const [form, setForm] = useState({ clientId: params.get("clientId") || "", eventId: params.get("eventId") || "", title: "", requestType: "IMAGE_SELECTION", categories: "", instructions: "", priority: "NORMAL", deadline: "" });
  const [message, setMessage] = useState("");
  const resource = useAccountManagerResource(async () => {
    if (!requestId) return accountManagerApi.listStudioRequests();
    const [request, messages2] = await Promise.all([accountManagerApi.getStudioRequest(requestId), accountManagerApi.listStudioRequestMessages(requestId)]);
    return { request, messages: asAccountManagerList(messages2) };
  }, requestId ? `studio-request:${requestId}` : "studio-requests");
  const record = requestId ? resource.data?.request || {} : {};
  const items = requestId ? [] : asAccountManagerList(resource.data);
  const messages = requestId ? resource.data?.messages || [] : [];
  async function createRequest(event) {
    event.preventDefault();
    const payload = { ...form, requiredCategories: form.categories.split(",").map((item) => item.trim()).filter(Boolean) };
    const created = await action.run(() => accountManagerApi.createStudioRequest(payload), t("accountManager.messages.studioRequestCreated"));
    if (created?.id) navigate(`/account-manager/studio-requests/${encodeURIComponent(created.id)}`);
  }
  async function submitRequest() {
    const updated = await action.run(() => accountManagerApi.submitStudioRequest(requestId), t("accountManager.messages.studioRequestSubmitted"));
    if (updated) resource.retry();
  }
  async function sendMessage(event) {
    event.preventDefault();
    const created = await action.run(() => accountManagerApi.addStudioRequestMessage(requestId, { content: message }), t("accountManager.messages.messageSent"));
    if (created) {
      setMessage("");
      resource.retry();
    }
  }
  const columns = [
    { key: "requestNumber", label: t("accountManager.labels.requestNumber"), render: (item) => item.requestNumber || item.id },
    { key: "title", label: t("accountManager.labels.title") },
    { key: "eventName", label: t("accountManager.labels.event") },
    { key: "requestType", label: t("accountManager.labels.type"), render: (item) => t(`accountManager.requestTypes.${String(item.requestType || "OTHER").toUpperCase()}`, { defaultValue: item.requestType }) },
    { key: "priority", label: t("accountManager.labels.priority") },
    { key: "status", label: t("accountManager.labels.status"), render: (item) => /* @__PURE__ */ jsx(AccountManagerStatus, { value: item.status }) },
    { key: "deadline", label: t("accountManager.labels.deadline"), render: (item) => formatAccountManagerDate(item.deadline) },
    { key: "actions", label: t("accountManager.labels.actions"), render: (item) => /* @__PURE__ */ jsx(AccountManagerLink, { to: `/account-manager/studio-requests/${encodeURIComponent(item.id)}`, children: t("accountManager.actions.open") }) }
  ];
  if (create) return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.studio_requests.create", children: /* @__PURE__ */ jsx(AccountManagerPage, { title: t("accountManager.studioRequests.create"), actions: /* @__PURE__ */ jsx(AccountManagerLink, { to: "/account-manager/studio-requests", children: t("accountManager.actions.back") }), children: /* @__PURE__ */ jsx(AccountManagerSection, { title: t("accountManager.studioRequests.details"), children: /* @__PURE__ */ jsxs("form", { className: "stack-form", onSubmit: createRequest, children: [
    /* @__PURE__ */ jsxs("div", { className: "field-grid field-grid--triple", children: [
      /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.clientId"), children: /* @__PURE__ */ jsx("input", { required: true, value: form.clientId, onChange: (event) => setForm({ ...form, clientId: event.target.value }) }) }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.eventId"), children: /* @__PURE__ */ jsx("input", { required: true, value: form.eventId, onChange: (event) => setForm({ ...form, eventId: event.target.value }) }) }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.requestType"), children: /* @__PURE__ */ jsx("select", { value: form.requestType, onChange: (event) => setForm({ ...form, requestType: event.target.value }), children: requestTypes.map((code) => /* @__PURE__ */ jsx("option", { value: code, children: t(`accountManager.requestTypes.${code}`) }, code)) }) }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.priority"), children: /* @__PURE__ */ jsx("select", { value: form.priority, onChange: (event) => setForm({ ...form, priority: event.target.value }), children: ["LOW", "NORMAL", "HIGH", "URGENT"].map((code) => /* @__PURE__ */ jsx("option", { value: code, children: t(`accountManager.priority.${code}`) }, code)) }) }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.deadline"), children: /* @__PURE__ */ jsx("input", { required: true, type: "date", value: form.deadline, onChange: (event) => setForm({ ...form, deadline: event.target.value }) }) }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.categories"), children: /* @__PURE__ */ jsx("input", { required: true, value: form.categories, onChange: (event) => setForm({ ...form, categories: event.target.value }), placeholder: t("accountManager.studioRequests.categoriesHint") }) })
    ] }),
    /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.title"), children: /* @__PURE__ */ jsx("input", { required: true, value: form.title, onChange: (event) => setForm({ ...form, title: event.target.value }) }) }),
    /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.instructions"), children: /* @__PURE__ */ jsx("textarea", { required: true, dir: "auto", value: form.instructions, onChange: (event) => setForm({ ...form, instructions: event.target.value }) }) }),
    /* @__PURE__ */ jsx("button", { className: "primary-button", type: "submit", disabled: action.pending, children: t("accountManager.actions.createRequest") }),
    /* @__PURE__ */ jsx(AccountManagerActionMessage, { error: action.error, success: action.success })
  ] }) }) }) });
  if (requestId) return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.studio_requests.view_own", children: /* @__PURE__ */ jsx(AccountManagerPage, { title: record.title || record.requestNumber || t("accountManager.pages.studioRequestDetail"), actions: /* @__PURE__ */ jsx(AccountManagerLink, { to: "/account-manager/studio-requests", children: t("accountManager.actions.back") }), children: /* @__PURE__ */ jsxs(AccountManagerResourceState, { loading: resource.loading, error: resource.error, retry: resource.retry, children: [
    /* @__PURE__ */ jsxs(AccountManagerSection, { title: t("accountManager.studioRequests.details"), children: [
      /* @__PURE__ */ jsxs("dl", { className: "detail-metadata", children: [
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: t("accountManager.labels.requestNumber") }),
          /* @__PURE__ */ jsx("dd", { children: record.requestNumber || record.id })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: t("accountManager.labels.client") }),
          /* @__PURE__ */ jsx("dd", { children: record.clientName || "\u2014" })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: t("accountManager.labels.event") }),
          /* @__PURE__ */ jsx("dd", { children: record.eventName || "\u2014" })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: t("accountManager.labels.deadline") }),
          /* @__PURE__ */ jsx("dd", { children: formatAccountManagerDate(record.deadline) })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: t("accountManager.labels.status") }),
          /* @__PURE__ */ jsx("dd", { children: /* @__PURE__ */ jsx(AccountManagerStatus, { value: record.status }) })
        ] })
      ] }),
      /* @__PURE__ */ jsx("p", { dir: "auto", children: record.instructions }),
      String(record.status).toUpperCase() === "DRAFT" ? /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", onClick: submitRequest, disabled: action.pending, children: t("accountManager.actions.submitRequest") }) : null
    ] }),
    /* @__PURE__ */ jsxs(AccountManagerSection, { title: t("accountManager.studioRequests.sharedConversation"), description: t("accountManager.studioRequests.sharedConversationNotice"), children: [
      /* @__PURE__ */ jsx("div", { className: "activity-list", children: messages.map((item) => /* @__PURE__ */ jsxs("article", { className: "activity-item", children: [
        /* @__PURE__ */ jsx("span", { className: "activity-dot activity-dot--green" }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("strong", { children: item.authorName || item.senderName }),
          /* @__PURE__ */ jsx("p", { dir: "auto", children: item.content }),
          /* @__PURE__ */ jsx("small", { children: formatAccountManagerDate(item.createdAt) })
        ] })
      ] }, item.id)) }),
      /* @__PURE__ */ jsxs("form", { className: "stack-form", onSubmit: sendMessage, children: [
        /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.message"), children: /* @__PURE__ */ jsx("textarea", { required: true, dir: "auto", value: message, onChange: (event) => setMessage(event.target.value) }) }),
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "submit", disabled: action.pending, children: t("accountManager.actions.send") })
      ] }),
      /* @__PURE__ */ jsx(AccountManagerActionMessage, { error: action.error, success: action.success })
    ] })
  ] }) }) });
  return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.studio_requests.view_own", children: /* @__PURE__ */ jsx(AccountManagerPage, { title: t("accountManager.pages.studioRequests"), description: t("accountManager.studioRequests.description"), actions: /* @__PURE__ */ jsx(AccountManagerLink, { className: "primary-button", to: "/account-manager/studio-requests/new", children: t("accountManager.actions.createRequest") }), children: /* @__PURE__ */ jsx(AccountManagerResourceState, { loading: resource.loading, error: resource.error, retry: resource.retry, empty: !items.length, emptyTitle: t("accountManager.states.noStudioRequests"), emptyMessage: t("accountManager.states.noStudioRequestsMessage"), children: /* @__PURE__ */ jsx("section", { className: "portal-panel", children: /* @__PURE__ */ jsx(AccountManagerTable, { columns, rows: items }) }) }) }) });
}
export function AccountManagerPhotographerUploadsPage({ batchId, activity = false }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ eventId: params.get("eventId") || "", photographerTaskId: params.get("taskId") || "", batchName: "", expiresInHours: 48, maxFiles: 1e3 });
  const action = useAccountManagerAction();
  const [created, setCreated] = useState(null);
  const [filters, setFilters] = useState({ search: "", uploadStatus: "", category: "", taskStatus: "" });
  const resource = useAccountManagerResource(() => activity ? accountManagerApi.listPhotographyUploadActivity(filters) : batchId ? accountManagerApi.getPhotographerUploadBatch(batchId) : Promise.resolve(null), activity ? `upload-activity:${JSON.stringify(filters)}` : batchId ? `upload:${batchId}` : "new-upload-link");
  async function createLink(event) {
    event.preventDefault();
    const result = await action.run(() => accountManagerApi.createPhotographerUploadLink(form), t("accountManager.messages.uploadLinkCreated"));
    if (result) setCreated(result);
  }
  async function retry() {
    const result = await action.run(() => accountManagerApi.retryPhotographerUploadBatch(batchId), t("accountManager.messages.uploadRetryStarted"));
    if (result) resource.setData(result);
  }
  if (activity) {
    const rows = asAccountManagerList(resource.data);
    const columns = [
      { key: "uploadedAt", label: "Time", render: (item) => formatAccountManagerDate(item.uploadedAt || item.createdAt) },
      { key: "fileName", label: "Filename" },
      { key: "clientName", label: "Client" },
      { key: "eventName", label: "Event" },
      { key: "photographerName", label: "Photographer" },
      { key: "categoryKey", label: "Category" },
      { key: "fileSize", label: "Size", render: (item) => item.fileSizeLabel || formatBytes(item.fileSize) },
      { key: "syncStatus", label: "OneDrive Status", render: (item) => /* @__PURE__ */ jsx(AccountManagerStatus, { value: item.syncStatus }) },
      { key: "uploadedByType", label: "Uploaded By" },
      { key: "status", label: "Status", render: (item) => /* @__PURE__ */ jsx(AccountManagerStatus, { value: item.status }) }
    ];
    return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.photographer_tasks.manage", children: /* @__PURE__ */ jsxs(AccountManagerPage, { title: "Photography Upload Activity", children: [
      /* @__PURE__ */ jsx(AccountManagerSection, { title: "Filters", children: /* @__PURE__ */ jsxs("div", { className: "field-grid field-grid--triple", children: [
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Search", children: /* @__PURE__ */ jsx("input", { value: filters.search, onChange: (event) => setFilters({ ...filters, search: event.target.value }), placeholder: "Filename / Event / Client / Photographer" }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Upload Status", children: /* @__PURE__ */ jsxs("select", { value: filters.uploadStatus, onChange: (event) => setFilters({ ...filters, uploadStatus: event.target.value }), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "All" }),
          ["completed", "uploading", "failed", "verification_failed", "deleted", "replaced"].map((status) => /* @__PURE__ */ jsx("option", { value: status, children: status }, status))
        ] }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Task Status", children: /* @__PURE__ */ jsxs("select", { value: filters.taskStatus, onChange: (event) => setFilters({ ...filters, taskStatus: event.target.value }), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "All" }),
          ["waiting_for_upload", "uploading", "under_review", "changes_requested", "completed"].map((status) => /* @__PURE__ */ jsx("option", { value: status, children: status }, status))
        ] }) })
      ] }) }),
      /* @__PURE__ */ jsx(AccountManagerResourceState, { loading: resource.loading, error: resource.error, retry: resource.retry, empty: !rows.length, emptyTitle: "No uploads yet", emptyMessage: "Photography uploads will appear here after photographers or Account Managers add media.", children: /* @__PURE__ */ jsx("section", { className: "portal-panel", children: /* @__PURE__ */ jsx(AccountManagerTable, { columns, rows }) }) })
    ] }) });
  }
  if (batchId) {
    const batch = resource.data || {};
    return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.photographer_uploads.create", children: /* @__PURE__ */ jsx(AccountManagerPage, { title: batch.batchName || t("accountManager.pages.uploadBatch"), actions: /* @__PURE__ */ jsx(AccountManagerLink, { to: "/account-manager/photographer-uploads", children: t("accountManager.actions.back") }), children: /* @__PURE__ */ jsxs(AccountManagerResourceState, { loading: resource.loading, error: resource.error, retry: resource.retry, children: [
      /* @__PURE__ */ jsx(AccountManagerSummary, { items: [{ label: t("accountManager.labels.totalFiles"), value: batch.totalFiles || 0 }, { label: t("accountManager.labels.completedFiles"), value: batch.completedFiles || 0 }, { label: t("accountManager.labels.failedFiles"), value: batch.failedFiles || 0 }, { label: t("accountManager.labels.duplicateFiles"), value: batch.duplicateFiles || 0 }] }),
      /* @__PURE__ */ jsxs(AccountManagerSection, { title: t("accountManager.photographerUploads.batchStatus"), children: [
        /* @__PURE__ */ jsx(AccountManagerStatus, { value: batch.status }),
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", disabled: !batch.failedFiles || action.pending, onClick: retry, children: t("accountManager.actions.retryFailed") }),
        /* @__PURE__ */ jsx(AccountManagerActionMessage, { error: action.error, success: action.success })
      ] })
    ] }) }) });
  }
  return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.photographer_uploads.create", children: /* @__PURE__ */ jsx(AccountManagerPage, { title: t("accountManager.pages.photographerUploads"), description: t("accountManager.photographerUploads.description"), children: /* @__PURE__ */ jsxs(AccountManagerSection, { title: t("accountManager.photographerUploads.createLink"), description: t("accountManager.photographerUploads.securityNotice"), children: [
    /* @__PURE__ */ jsxs("form", { className: "stack-form", onSubmit: createLink, children: [
      /* @__PURE__ */ jsxs("div", { className: "field-grid field-grid--double", children: [
        /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.eventId"), children: /* @__PURE__ */ jsx("input", { required: true, value: form.eventId, onChange: (event) => setForm({ ...form, eventId: event.target.value }) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.photographerTaskId"), children: /* @__PURE__ */ jsx("input", { value: form.photographerTaskId, onChange: (event) => setForm({ ...form, photographerTaskId: event.target.value }) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.batchName"), children: /* @__PURE__ */ jsx("input", { required: true, value: form.batchName, onChange: (event) => setForm({ ...form, batchName: event.target.value }) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.linkExpiry"), children: /* @__PURE__ */ jsx("input", { type: "number", min: "1", max: "168", value: form.expiresInHours, onChange: (event) => setForm({ ...form, expiresInHours: Number(event.target.value) }) }) })
      ] }),
      /* @__PURE__ */ jsx("button", { className: "primary-button", type: "submit", disabled: action.pending, children: t("accountManager.actions.createUploadLink") })
    ] }),
    created ? /* @__PURE__ */ jsx("div", { className: "connection-card", children: /* @__PURE__ */ jsxs("div", { className: "connection-card__copy", children: [
      /* @__PURE__ */ jsx("strong", { children: t("accountManager.photographerUploads.linkReady") }),
      /* @__PURE__ */ jsx("p", { children: /* @__PURE__ */ jsx("a", { href: created.uploadUrl || created.url, target: "_blank", rel: "noreferrer", children: created.uploadUrl || created.url }) }),
      /* @__PURE__ */ jsx("small", { children: t("accountManager.photographerUploads.originalsNotice") })
    ] }) }) : null,
    /* @__PURE__ */ jsx(AccountManagerActionMessage, { error: action.error, success: action.success })
  ] }) }) });
}
function LegacyAccountManagerPhotographerTasksPage({ taskId }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [showCreate, setShowCreate] = useState(Boolean(params.get("eventId")));
  const [form, setForm] = useState({ clientId: params.get("clientId") || "", eventId: params.get("eventId") || "", photographerId: "", title: "", instructions: "", priority: "NORMAL", eventDate: "", location: "", uploadDeadline: "" });
  const [message, setMessage] = useState("");
  const action = useAccountManagerAction();
  const resource = useAccountManagerResource(async () => {
    if (!taskId) return accountManagerApi.listPhotographerTasks();
    const [task, messages] = await Promise.all([accountManagerApi.getPhotographerTask(taskId), accountManagerApi.listPhotographerTaskMessages(taskId)]);
    return { task, messages: asAccountManagerList(messages) };
  }, taskId ? `photographer-task:${taskId}` : "photographer-tasks");
  const record = taskId ? resource.data?.task || {} : {};
  const items = taskId ? [] : asAccountManagerList(resource.data);
  async function createTask(event) {
    event.preventDefault();
    const created = await action.run(() => accountManagerApi.createPhotographerTask(form), t("accountManager.messages.photographerTaskCreated"));
    if (created) {
      setShowCreate(false);
      resource.retry();
    }
  }
  async function sendMessage(event) {
    event.preventDefault();
    const created = await action.run(() => accountManagerApi.addPhotographerTaskMessage(taskId, { content: message }), t("accountManager.messages.messageSent"));
    if (created) {
      setMessage("");
      resource.retry();
    }
  }
  const columns = [
    { key: "taskNumber", label: t("accountManager.labels.taskNumber"), render: (item) => item.taskNumber || item.id },
    { key: "title", label: t("accountManager.labels.title") },
    { key: "photographerName", label: t("accountManager.labels.photographer") },
    { key: "eventName", label: t("accountManager.labels.event") },
    { key: "status", label: t("accountManager.labels.status"), render: (item) => /* @__PURE__ */ jsx(AccountManagerStatus, { value: item.status }) },
    { key: "uploadDeadline", label: t("accountManager.labels.uploadDeadline"), render: (item) => formatAccountManagerDate(item.uploadDeadline) },
    { key: "actions", label: t("accountManager.labels.actions"), render: (item) => /* @__PURE__ */ jsx(AccountManagerLink, { to: `/account-manager/photographer-tasks/${encodeURIComponent(item.id)}`, children: t("accountManager.actions.open") }) }
  ];
  if (taskId) return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.photographer_tasks.manage", children: /* @__PURE__ */ jsx(AccountManagerPage, { title: record.title || t("accountManager.pages.photographerTaskDetail"), actions: /* @__PURE__ */ jsx(AccountManagerLink, { to: "/account-manager/photographer-tasks", children: t("accountManager.actions.back") }), children: /* @__PURE__ */ jsxs(AccountManagerResourceState, { loading: resource.loading, error: resource.error, retry: resource.retry, children: [
    /* @__PURE__ */ jsxs(AccountManagerSection, { title: t("accountManager.photographerTasks.details"), children: [
      /* @__PURE__ */ jsxs("dl", { className: "detail-metadata", children: [
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: t("accountManager.labels.photographer") }),
          /* @__PURE__ */ jsx("dd", { children: record.photographerName || "\u2014" })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: t("accountManager.labels.event") }),
          /* @__PURE__ */ jsx("dd", { children: record.eventName || "\u2014" })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: t("accountManager.labels.uploadDeadline") }),
          /* @__PURE__ */ jsx("dd", { children: formatAccountManagerDate(record.uploadDeadline) })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: t("accountManager.labels.status") }),
          /* @__PURE__ */ jsx("dd", { children: /* @__PURE__ */ jsx(AccountManagerStatus, { value: record.status }) })
        ] })
      ] }),
      /* @__PURE__ */ jsx("p", { dir: "auto", children: record.instructions }),
      /* @__PURE__ */ jsx(AccountManagerLink, { className: "secondary-button", to: `/account-manager/photographer-uploads?eventId=${encodeURIComponent(record.eventId || "")}&taskId=${encodeURIComponent(record.id)}`, children: t("accountManager.actions.createUploadLink") })
    ] }),
    /* @__PURE__ */ jsxs(AccountManagerSection, { title: t("accountManager.photographerTasks.sharedConversation"), description: t("accountManager.photographerTasks.sharedConversationNotice"), children: [
      /* @__PURE__ */ jsx("div", { className: "activity-list", children: (resource.data?.messages || []).map((item) => /* @__PURE__ */ jsxs("article", { className: "activity-item", children: [
        /* @__PURE__ */ jsx("span", { className: "activity-dot activity-dot--blue" }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("strong", { children: item.authorName || item.senderName }),
          /* @__PURE__ */ jsx("p", { dir: "auto", children: item.content })
        ] })
      ] }, item.id)) }),
      /* @__PURE__ */ jsxs("form", { className: "stack-form", onSubmit: sendMessage, children: [
        /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.message"), children: /* @__PURE__ */ jsx("textarea", { required: true, dir: "auto", value: message, onChange: (event) => setMessage(event.target.value) }) }),
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "submit", disabled: action.pending, children: t("accountManager.actions.send") })
      ] }),
      /* @__PURE__ */ jsx(AccountManagerActionMessage, { error: action.error, success: action.success })
    ] })
  ] }) }) });
  return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.photographer_tasks.manage", children: /* @__PURE__ */ jsxs(AccountManagerPage, { title: t("accountManager.pages.photographerTasks"), description: t("accountManager.photographerTasks.description"), actions: /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", onClick: () => setShowCreate((value) => !value), children: t("accountManager.actions.createPhotographerTask") }), children: [
    showCreate ? /* @__PURE__ */ jsx(AccountManagerSection, { title: t("accountManager.photographerTasks.create"), children: /* @__PURE__ */ jsxs("form", { className: "stack-form", onSubmit: createTask, children: [
      /* @__PURE__ */ jsxs("div", { className: "field-grid field-grid--triple", children: [
        ["clientId", "eventId", "photographerId"].map((key) => /* @__PURE__ */ jsx(AccountManagerField, { label: t(`accountManager.labels.${key}`), children: /* @__PURE__ */ jsx("input", { required: true, value: form[key], onChange: (event) => setForm({ ...form, [key]: event.target.value }) }) }, key)),
        /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.priority"), children: /* @__PURE__ */ jsx("select", { value: form.priority, onChange: (event) => setForm({ ...form, priority: event.target.value }), children: ["LOW", "NORMAL", "HIGH", "URGENT"].map((code) => /* @__PURE__ */ jsx("option", { children: code }, code)) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.eventDate"), children: /* @__PURE__ */ jsx("input", { type: "date", value: form.eventDate, onChange: (event) => setForm({ ...form, eventDate: event.target.value }) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.uploadDeadline"), children: /* @__PURE__ */ jsx("input", { type: "date", value: form.uploadDeadline, onChange: (event) => setForm({ ...form, uploadDeadline: event.target.value }) }) })
      ] }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.title"), children: /* @__PURE__ */ jsx("input", { required: true, value: form.title, onChange: (event) => setForm({ ...form, title: event.target.value }) }) }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: t("accountManager.labels.instructions"), children: /* @__PURE__ */ jsx("textarea", { required: true, dir: "auto", value: form.instructions, onChange: (event) => setForm({ ...form, instructions: event.target.value }) }) }),
      /* @__PURE__ */ jsx("button", { className: "primary-button", type: "submit", disabled: action.pending, children: t("accountManager.actions.create") }),
      /* @__PURE__ */ jsx(AccountManagerActionMessage, { error: action.error, success: action.success })
    ] }) }) : null,
    /* @__PURE__ */ jsx(AccountManagerResourceState, { loading: resource.loading, error: resource.error, retry: resource.retry, empty: !items.length, emptyTitle: t("accountManager.states.noPhotographerTasks"), emptyMessage: t("accountManager.states.noPhotographerTasksMessage"), children: /* @__PURE__ */ jsx("section", { className: "portal-panel", children: /* @__PURE__ */ jsx(AccountManagerTable, { columns, rows: items }) }) })
  ] }) });
}
export function AccountManagerPhotographerTasksPage({ taskId }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [showCreate, setShowCreate] = useState(Boolean(params.get("eventId")) || params.get("create") === "1");
  const [form, setForm] = useState({
    eventId: params.get("eventId") || "",
    title: "",
    photographerName: "",
    photographerEmail: "",
    photographerPhone: "",
    photographerAgency: "",
    uploadDeadline: "",
    linkExpirationDate: "",
    instructions: "",
    notes: ""
  });
  const [createdTask, setCreatedTask] = useState(null);
  const [filters, setFilters] = useState({ search: "", status: "" });
  const [selectedMedia, setSelectedMedia] = useState([]);
  const [targetCategory, setTargetCategory] = useState("");
  const [changeMessage, setChangeMessage] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [extendedExpiry, setExtendedExpiry] = useState("");
  const action = useAccountManagerAction();
  const resource = useAccountManagerResource(() => taskId ? accountManagerApi.getPhotographerTask(taskId) : accountManagerApi.listPhotographerTasks(filters), taskId ? `photography-task:${taskId}` : `photography-tasks:${JSON.stringify(filters)}`);
  const eventsResource = useAccountManagerResource(() => taskId ? Promise.resolve({ items: [] }) : accountManagerApi.listEvents({ pageSize: 100 }), taskId ? "photography-events:none" : "photography-events");
  const events = asAccountManagerList(eventsResource.data);
  const selectedEvent = events.find((item) => String(item.id) === String(form.eventId));
  const record = taskId ? resource.data || {} : {};
  const items = taskId ? [] : asAccountManagerList(resource.data);
  const media = record.media || [];
  const categories = record.categories || [];
  const status = String(record.status || "").toLowerCase();
  const canReview = ["submitted", "resubmitted", "processing", "partially_ready", "ready", "under_review", "am_editing"].includes(status);
  const editableByAm = ["under_review", "am_editing"].includes(status);
  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  function toggleMedia(mediaId) {
    setSelectedMedia((current) => current.includes(mediaId) ? current.filter((id) => id !== mediaId) : [...current, mediaId]);
  }
  async function runAndRefresh(fn, success) {
    const result = await action.run(fn, success);
    if (result?.taskNumber && taskId) resource.setData(result);
    else if (result) resource.retry();
  }
  async function createTask(event) {
    event.preventDefault();
    const result = await action.run(() => accountManagerApi.createPhotographerTask({
      ...form,
      title: form.title || `${selectedEvent?.name || "Event"} photography delivery`,
      clientId: selectedEvent?.clientId,
      photographyDate: selectedEvent?.eventDate,
      venue: selectedEvent?.venue || selectedEvent?.location,
      allowExtraCategories: false,
      requiredCategories: ["setup", "general"]
    }), t("accountManager.messages.photographerTaskCreated"));
    if (result) {
      setCreatedTask(result);
      setShowCreate(false);
      resource.retry();
    }
  }
  async function copyLink() {
    const link = normalizePublicLink(record.currentLink?.publicUrl || record.currentLink?.uploadUrl || "");
    if (link) await navigator.clipboard?.writeText(`${window.location.origin}${link}`);
  }
  if (taskId) return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.photographer_tasks.manage", children: /* @__PURE__ */ jsx(AccountManagerPage, { title: canReview ? "Photography Review" : record.title || "Photography Task", description: `${record.clientName || ""}${record.eventName ? ` \xB7 ${record.eventName}` : ""}`, actions: /* @__PURE__ */ jsx(AccountManagerLink, { to: "/account-manager/photography/tasks", children: "Back" }), children: /* @__PURE__ */ jsxs(AccountManagerResourceState, { loading: resource.loading, error: resource.error, retry: resource.retry, children: [
    /* @__PURE__ */ jsx(AccountManagerSummary, { items: [
      { label: "Images", value: record.progress?.imageCount || 0 },
      { label: "Total Size", value: record.progress?.totalSizeLabel || "0 B" },
      { label: "Upload Buckets", value: `${record.progress?.completedRequiredCategoryCount || 0} / ${record.progress?.requiredCategoryCount || categories.length || 2}` },
      { label: "Upload Errors", value: record.progress?.failedFiles || 0 },
      { label: "Delivery", value: `Version ${record.currentDeliveryVersion || Math.max(1, record.deliveries?.length || 1)}` },
      { label: "Status", value: /* @__PURE__ */ jsx(AccountManagerStatus, { value: record.status }) }
    ] }),
    /* @__PURE__ */ jsxs(AccountManagerSection, { title: "Overview", children: [
      /* @__PURE__ */ jsxs("dl", { className: "detail-metadata", children: [
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: "Photographer" }),
          /* @__PURE__ */ jsx("dd", { children: record.photographerName || "-" })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: "Agency" }),
          /* @__PURE__ */ jsx("dd", { children: record.photographerAgency || "-" })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: "Client" }),
          /* @__PURE__ */ jsx("dd", { children: record.clientName || "-" })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: "Event" }),
          /* @__PURE__ */ jsx("dd", { children: record.eventName || "-" })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: "Shoot Date" }),
          /* @__PURE__ */ jsx("dd", { children: formatAccountManagerDate(record.shootDate || record.eventDate) })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: "Venue" }),
          /* @__PURE__ */ jsx("dd", { children: record.venue || record.location || "-" })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: "Deadline" }),
          /* @__PURE__ */ jsx("dd", { children: formatAccountManagerDate(record.uploadDeadline) })
        ] })
      ] }),
      /* @__PURE__ */ jsx("p", { dir: "auto", children: record.instructions })
    ] }),
    /* @__PURE__ */ jsxs(AccountManagerSection, { title: "Secure Photographer Link", children: [
      record.currentLink ? /* @__PURE__ */ jsx("div", { className: "connection-card", children: /* @__PURE__ */ jsxs("div", { className: "connection-card__copy", children: [
        /* @__PURE__ */ jsx("strong", { children: record.currentLink.linkStatus }),
        /* @__PURE__ */ jsx("p", { children: record.currentLink.publicUrl || record.currentLink.uploadUrl ? /* @__PURE__ */ jsx("a", { href: normalizePublicLink(record.currentLink.publicUrl || record.currentLink.uploadUrl), target: "_blank", rel: "noreferrer", children: normalizePublicLink(record.currentLink.publicUrl || record.currentLink.uploadUrl) }) : "For security, the secret link is only shown when it is created or regenerated." })
      ] }) }) : /* @__PURE__ */ jsx("p", { children: "No active link generated." }),
      /* @__PURE__ */ jsxs("div", { className: "studio-actions", children: [
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", disabled: !record.currentLink?.publicUrl && !record.currentLink?.uploadUrl, onClick: copyLink, children: "Copy Link" }),
        record.currentLink ? /* @__PURE__ */ jsx("a", { className: "secondary-button", href: normalizePublicLink(record.currentLink.publicUrl || record.currentLink.uploadUrl), target: "_blank", rel: "noreferrer", children: "Open Link" }) : null,
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", onClick: () => runAndRefresh(() => accountManagerApi.regeneratePhotographerTaskLink(taskId), "Link regenerated"), children: "Regenerate" }),
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", onClick: () => runAndRefresh(() => accountManagerApi.disablePhotographerTaskLink(taskId), "Link disabled"), children: "Disable" })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "field-grid field-grid--double", children: [
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Extend expiration", children: /* @__PURE__ */ jsx("input", { type: "datetime-local", value: extendedExpiry, onChange: (event) => setExtendedExpiry(event.target.value) }) }),
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", disabled: !extendedExpiry, onClick: () => runAndRefresh(() => accountManagerApi.extendPhotographerTaskLink(taskId, extendedExpiry), "Expiration extended"), children: "Extend Link" })
      ] })
    ] }),
    /* @__PURE__ */ jsx(AccountManagerSection, { title: "Photographer Upload Buckets", description: "The photographer only chooses Setup or General. Detailed categories are assigned by the media pipeline.", children: /* @__PURE__ */ jsx("div", { className: "photography-category-grid", children: categories.map((category) => /* @__PURE__ */ jsxs("article", { className: "portal-card", children: [
      /* @__PURE__ */ jsx("strong", { children: category.name }),
      /* @__PURE__ */ jsxs("span", { children: [
        category.imageCount || 0,
        " images"
      ] }),
      /* @__PURE__ */ jsx("small", { children: category.required ? category.completed ? "Complete" : "Missing" : "Optional" })
    ] }, category.key || category.id)) }) }),
    /* @__PURE__ */ jsx(AccountManagerSection, { title: "Processing", children: /* @__PURE__ */ jsx("div", { className: "photography-processing-grid", children: ["UPLOADED", "QUEUED", "VALIDATING", "CLASSIFYING", "EMBEDDING", "INDEXING", "READY", "NEEDS_REVIEW", "FAILED"].map((stage) => {
      const count = media.filter((item) => String(item.processingStatus || item.status || "").toUpperCase() === stage).length;
      return /* @__PURE__ */ jsxs("article", { className: "portal-card", children: [
        /* @__PURE__ */ jsx("span", { children: stage.replaceAll("_", " ") }),
        /* @__PURE__ */ jsx("strong", { children: count })
      ] }, stage);
    }) }) }),
    /* @__PURE__ */ jsxs(AccountManagerSection, { title: "Review Actions", children: [
      /* @__PURE__ */ jsxs("div", { className: "studio-actions", children: [
        /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", disabled: !canReview || action.pending, onClick: () => runAndRefresh(() => accountManagerApi.approvePhotographyDelivery(taskId, { note: reviewNote }), "Delivery approved"), children: "Approve Delivery" }),
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", disabled: !canReview || action.pending, onClick: () => runAndRefresh(() => accountManagerApi.requestPhotographyChanges(taskId, { generalMessage: changeMessage, items: selectedMedia.map((mediaId) => ({ mediaId, type: "OTHER", message: changeMessage })) }), "Changes requested"), children: "Request Changes" }),
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", disabled: !canReview || action.pending, onClick: () => runAndRefresh(() => accountManagerApi.startPhotographySelfEdit(taskId), "Self edit started"), children: "Edit Myself" })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "field-grid field-grid--double", children: [
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Review note", children: /* @__PURE__ */ jsx("textarea", { value: reviewNote, onChange: (event) => setReviewNote(event.target.value) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Change request message", children: /* @__PURE__ */ jsx("textarea", { value: changeMessage, onChange: (event) => setChangeMessage(event.target.value) }) })
      ] })
    ] }),
    /* @__PURE__ */ jsxs(AccountManagerSection, { title: "Editable Gallery", children: [
      /* @__PURE__ */ jsxs("div", { className: "studio-actions", children: [
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Move to Category", children: /* @__PURE__ */ jsxs("select", { value: targetCategory, onChange: (event) => setTargetCategory(event.target.value), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "Select" }),
          categories.map((category) => /* @__PURE__ */ jsx("option", { value: category.key || category.id, children: category.name }, category.key || category.id))
        ] }) }),
        /* @__PURE__ */ jsxs("button", { className: "secondary-button", type: "button", disabled: !editableByAm || !selectedMedia.length || !targetCategory, onClick: () => runAndRefresh(() => accountManagerApi.changePhotographyMediaCategory(taskId, { mediaIds: selectedMedia, categoryKey: targetCategory }), "Images moved"), children: [
          "Move ",
          selectedMedia.length || "",
          " Images"
        ] }),
        /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", disabled: !editableByAm || !selectedMedia.length, onClick: () => runAndRefresh(() => accountManagerApi.removePhotographyMedia(taskId, { mediaIds: selectedMedia, reason: "Removed during Account Manager review" }), "Images removed"), children: "Remove" })
      ] }),
      /* @__PURE__ */ jsx("div", { className: "photography-gallery", children: media.map((item) => {
        const aiCategoryDiffers = item.aiSuggestedCategory && String(item.aiSuggestedCategory).toLowerCase() !== String(item.categoryKey || "").toLowerCase();
        return /* @__PURE__ */ jsxs("article", { className: `photography-thumb ${selectedMedia.includes(item.id) ? "photography-thumb--selected" : ""}`, children: [
          /* @__PURE__ */ jsx("button", { type: "button", onClick: () => toggleMedia(item.id), children: /* @__PURE__ */ jsx("span", { children: item.originalFileName || item.fileName }) }),
          /* @__PURE__ */ jsxs("small", { children: [
            item.categoryKey,
            " \xB7 ",
            item.fileSizeLabel || formatBytes(item.fileSize)
          ] }),
          /* @__PURE__ */ jsx(AccountManagerStatus, { value: item.syncStatus || item.status }),
          item.aiSuggestedCategory ? /* @__PURE__ */ jsxs("div", { className: "photography-thumb__ai", title: item.detections?.length ? item.detections.map((detection) => `${detection.label} (${detection.confidence}%)`).join(", ") : "", children: [
            /* @__PURE__ */ jsxs("small", { children: [
              "AI: ",
              item.aiSuggestedCategory,
              item.aiConfidence !== null ? ` \xB7 ${item.aiConfidence}%` : ""
            ] }),
            item.detections?.length ? /* @__PURE__ */ jsx("small", { className: "photography-thumb__detections", children: item.detections.map((detection) => detection.label).join(", ") }) : null,
            aiCategoryDiffers && editableByAm ? /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "secondary-button",
                disabled: action.pending,
                onClick: () => runAndRefresh(() => accountManagerApi.changePhotographyMediaCategory(taskId, { mediaIds: [item.id], categoryKey: item.aiSuggestedCategory }), "Category updated from AI suggestion"),
                children: "Use AI suggestion"
              }
            ) : null
          ] }) : null
        ] }, item.id);
      }) })
    ] }),
    /* @__PURE__ */ jsx(AccountManagerSection, { title: "Delivery Version History", children: /* @__PURE__ */ jsx("div", { className: "activity-list", children: (record.deliveries || []).map((delivery) => /* @__PURE__ */ jsxs("article", { className: "activity-item", children: [
      /* @__PURE__ */ jsx("span", { className: "activity-dot activity-dot--green" }),
      /* @__PURE__ */ jsxs("div", { children: [
        /* @__PURE__ */ jsxs("strong", { children: [
          "Version ",
          delivery.version,
          " \xB7 ",
          delivery.status
        ] }),
        /* @__PURE__ */ jsxs("p", { children: [
          delivery.imageCount,
          " images \xB7 ",
          formatBytes(delivery.totalSize)
        ] }),
        /* @__PURE__ */ jsx("small", { children: formatAccountManagerDate(delivery.reviewedAt || delivery.createdAt) })
      ] })
    ] }, delivery.id)) }) }),
    /* @__PURE__ */ jsx(AccountManagerSection, { title: "Activity History", children: /* @__PURE__ */ jsx("div", { className: "activity-list", children: (record.activity || []).map((item) => /* @__PURE__ */ jsxs("article", { className: "activity-item", children: [
      /* @__PURE__ */ jsx("span", { className: "activity-dot activity-dot--blue" }),
      /* @__PURE__ */ jsxs("div", { children: [
        /* @__PURE__ */ jsx("strong", { children: item.action }),
        /* @__PURE__ */ jsx("p", { children: item.detail || item.resource || "" }),
        /* @__PURE__ */ jsx("small", { children: formatAccountManagerDate(item.createdAt || item.created_at) })
      ] })
    ] }, item.id)) }) }),
    /* @__PURE__ */ jsx(AccountManagerActionMessage, { error: action.error, success: action.success })
  ] }) }) });
  const summary = {
    total: items.length,
    waiting: items.filter((item) => ["waiting_for_upload", "link_generated"].includes(item.status)).length,
    uploading: items.filter((item) => item.status === "uploading").length,
    review: items.filter((item) => ["submitted", "resubmitted", "under_review"].includes(item.status)).length,
    changes: items.filter((item) => item.status === "changes_requested").length,
    completed: items.filter((item) => ["approved", "completed"].includes(item.status)).length
  };
  const columns = [
    { key: "status", label: "Status", render: (item) => /* @__PURE__ */ jsx(AccountManagerStatus, { value: item.status }) },
    { key: "title", label: "Task" },
    { key: "clientName", label: "Client" },
    { key: "eventName", label: "Event" },
    { key: "photographerName", label: "Photographer" },
    { key: "shootDate", label: "Shoot Date", render: (item) => formatAccountManagerDate(item.shootDate || item.eventDate) },
    { key: "progress", label: "Upload Progress", render: (item) => `${item.progress?.percentage || 0}%` },
    { key: "images", label: "Images", render: (item) => item.progress?.imageCount || item.progress?.completedFiles || 0 },
    { key: "uploadDeadline", label: "Deadline", render: (item) => formatAccountManagerDate(item.uploadDeadline) },
    { key: "updatedAt", label: "Last Activity", render: (item) => formatAccountManagerDate(item.updatedAt) },
    { key: "actions", label: "Actions", render: (item) => /* @__PURE__ */ jsx(AccountManagerLink, { to: `/account-manager/photography/tasks/${encodeURIComponent(item.id)}`, children: "View Task" }) }
  ];
  return /* @__PURE__ */ jsx(AccountManagerPermissionBoundary, { permission: "account_manager.photographer_tasks.manage", children: /* @__PURE__ */ jsxs(AccountManagerPage, { title: "Photography Tasks", description: "Manage photography assignments, photographer deliveries, media uploads and reviews.", actions: /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", onClick: () => setShowCreate((value) => !value), children: "+ Create Photography Task" }), children: [
    /* @__PURE__ */ jsx(AccountManagerSummary, { items: [{ label: "Total Tasks", value: summary.total }, { label: "Waiting for Photographer", value: summary.waiting }, { label: "Upload In Progress", value: summary.uploading }, { label: "Waiting for Review", value: summary.review }, { label: "Changes Requested", value: summary.changes }, { label: "Completed", value: summary.completed }] }),
    createdTask?.currentLink?.publicUrl || createdTask?.currentLink?.uploadUrl ? /* @__PURE__ */ jsxs(AccountManagerSection, { title: "Secure link created", description: "Copy this link now. Paradigm stores only its hash and will not reveal the secret again.", children: [
      /* @__PURE__ */ jsx("div", { className: "connection-card", children: /* @__PURE__ */ jsxs("div", { className: "connection-card__copy", children: [
        /* @__PURE__ */ jsx("strong", { children: createdTask.taskNumber }),
        /* @__PURE__ */ jsx("p", { children: `${window.location.origin}${normalizePublicLink(createdTask.currentLink.publicUrl || createdTask.currentLink.uploadUrl)}` })
      ] }) }),
      /* @__PURE__ */ jsxs("div", { className: "studio-actions", children: [
        /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", onClick: () => navigator.clipboard?.writeText(`${window.location.origin}${normalizePublicLink(createdTask.currentLink.publicUrl || createdTask.currentLink.uploadUrl)}`), children: "Copy secure link" }),
        /* @__PURE__ */ jsx(AccountManagerLink, { to: `/account-manager/photography/tasks/${encodeURIComponent(createdTask.id)}`, children: "Open task" })
      ] })
    ] }) : null,
    showCreate ? /* @__PURE__ */ jsx(AccountManagerSection, { title: "Create Photography Task", description: "Select an authorized Paradigm event. Client, date, and location come from the event record.", children: /* @__PURE__ */ jsxs("form", { className: "stack-form", onSubmit: createTask, children: [
      /* @__PURE__ */ jsxs("div", { className: "field-grid field-grid--triple", children: [
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Event *", children: /* @__PURE__ */ jsxs("select", { required: true, value: form.eventId, onChange: (event) => setField("eventId", event.target.value), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "Select event" }),
          events.map((item) => /* @__PURE__ */ jsxs("option", { value: item.id, children: [
            item.name,
            " \xB7 ",
            formatAccountManagerDate(item.eventDate)
          ] }, item.id))
        ] }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Client", children: /* @__PURE__ */ jsx("input", { readOnly: true, value: selectedEvent?.clientName || selectedEvent?.client?.name || selectedEvent?.clientId || "" }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Event date", children: /* @__PURE__ */ jsx("input", { readOnly: true, value: selectedEvent?.eventDate || "" }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Location", children: /* @__PURE__ */ jsx("input", { readOnly: true, value: selectedEvent?.venue || selectedEvent?.location || "" }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Task Title", children: /* @__PURE__ */ jsx("input", { value: form.title, onChange: (event) => setField("title", event.target.value), placeholder: selectedEvent ? `${selectedEvent.name} photography delivery` : "" }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Photographer Name *", children: /* @__PURE__ */ jsx("input", { required: true, value: form.photographerName, onChange: (event) => setField("photographerName", event.target.value) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Photographer Email", children: /* @__PURE__ */ jsx("input", { type: "email", value: form.photographerEmail, onChange: (event) => setField("photographerEmail", event.target.value) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Photographer Phone", children: /* @__PURE__ */ jsx("input", { value: form.photographerPhone, onChange: (event) => setField("photographerPhone", event.target.value) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Company / Agency", children: /* @__PURE__ */ jsx("input", { value: form.photographerAgency, onChange: (event) => setField("photographerAgency", event.target.value) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Upload Deadline *", children: /* @__PURE__ */ jsx("input", { required: true, type: "datetime-local", value: form.uploadDeadline, onChange: (event) => setField("uploadDeadline", event.target.value) }) }),
        /* @__PURE__ */ jsx(AccountManagerField, { label: "Link Expiration Date", children: /* @__PURE__ */ jsx("input", { type: "datetime-local", value: form.linkExpirationDate, onChange: (event) => setField("linkExpirationDate", event.target.value) }) })
      ] }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: "Instructions", children: /* @__PURE__ */ jsx("textarea", { dir: "auto", value: form.instructions, onChange: (event) => setField("instructions", event.target.value) }) }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: "Notes", children: /* @__PURE__ */ jsx("textarea", { dir: "auto", value: form.notes, onChange: (event) => setField("notes", event.target.value) }) }),
      /* @__PURE__ */ jsxs("div", { className: "photography-category-grid", children: [
        /* @__PURE__ */ jsxs("article", { className: "portal-card", children: [
          /* @__PURE__ */ jsx("strong", { children: "Setup" }),
          /* @__PURE__ */ jsx("span", { children: "Stage, podium, backdrop, branding, registration, ballroom, booths, lighting and signage." })
        ] }),
        /* @__PURE__ */ jsxs("article", { className: "portal-card", children: [
          /* @__PURE__ */ jsx("strong", { children: "General Pictures" }),
          /* @__PURE__ */ jsx("span", { children: "People, speakers, guests, activities, crowd, ceremony and networking." })
        ] })
      ] }),
      /* @__PURE__ */ jsx("button", { className: "primary-button", type: "submit", disabled: action.pending || eventsResource.loading, children: "Create Task & Generate Link" }),
      /* @__PURE__ */ jsx(AccountManagerActionMessage, { error: action.error, success: action.success })
    ] }) }) : null,
    /* @__PURE__ */ jsx("section", { className: "portal-panel", children: /* @__PURE__ */ jsxs("div", { className: "field-grid field-grid--double", children: [
      /* @__PURE__ */ jsx(AccountManagerField, { label: "Search", children: /* @__PURE__ */ jsx("input", { value: filters.search, onChange: (event) => setFilters((current) => ({ ...current, search: event.target.value })), placeholder: "Task, event, client or photographer" }) }),
      /* @__PURE__ */ jsx(AccountManagerField, { label: "Status", children: /* @__PURE__ */ jsxs("select", { value: filters.status, onChange: (event) => setFilters((current) => ({ ...current, status: event.target.value })), children: [
        /* @__PURE__ */ jsx("option", { value: "", children: "All statuses" }),
        ["waiting_for_upload", "uploading", "submitted", "processing", "partially_ready", "ready", "failed", "expired", "revoked"].map((value) => /* @__PURE__ */ jsx("option", { value, children: value.replaceAll("_", " ") }, value))
      ] }) })
    ] }) }),
    /* @__PURE__ */ jsx(AccountManagerResourceState, { loading: resource.loading, error: resource.error, retry: resource.retry, empty: !items.length, emptyTitle: t("accountManager.states.noPhotographerTasks"), emptyMessage: t("accountManager.states.noPhotographerTasksMessage"), children: /* @__PURE__ */ jsx("section", { className: "portal-panel", children: /* @__PURE__ */ jsx(AccountManagerTable, { columns, rows: items }) }) })
  ] }) });
}
