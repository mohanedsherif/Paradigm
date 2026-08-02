import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { accountManagerAdminApi, adminItems } from "../services/accountManagerAdminApi.js";
import { AdminActionMessage, AdminPage, AdminResourceState, AdminSection, AdminStatus, AdminTable, useAdminAction, useAdminResource } from "../components/AccountManagerAdminUi.jsx";
function formatRole(value) {
  return String(value || "account_manager").replaceAll("_", " ");
}
function getInitials(name) {
  return String(name || "AM").split(" ").filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() || "").join("") || "AM";
}
function formatDateTime(value) {
  if (!value) return "No activity yet";
  return new Date(value).toLocaleString();
}
function clampPercent(value) {
  return Math.max(0, Math.min(100, Number(value || 0)));
}
function buildTeamStats(members) {
  return [
    ["Visible team", members.length, "Account managers"],
    ["Active tasks", members.reduce((sum, member) => sum + Number(member.activeTasks || 0), 0), "Open workload"],
    ["Overdue tasks", members.reduce((sum, member) => sum + Number(member.overdueTasks || 0), 0), "Needs attention"],
    ["Active events", members.reduce((sum, member) => sum + Number(member.activeEvents || 0), 0), "Owned events"]
  ];
}
function TeamStateBadge({ value }) {
  const normalized = String(value || "available").replaceAll("_", "-");
  return /* @__PURE__ */ jsx("span", { className: `studio-chip studio-chip--${normalized}`, children: String(value || "available").replaceAll("_", " ") });
}
function AccountManagerAdminTeamStudioView({ members, onOpenMember, onAssignTask }) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState({ search: "", state: "", focus: "" });
  const [selectedMemberId, setSelectedMemberId] = useState(members[0]?.id || null);
  const rows = useMemo(() => members.filter((member) => {
    const search = filters.search.trim().toLowerCase();
    if (search && ![member.name, member.email, member.role, member.state, member.availability, member.explanation].some((value) => String(value || "").toLowerCase().includes(search))) return false;
    if (filters.state && String(member.state || "").toLowerCase() !== filters.state) return false;
    if (filters.focus === "overloaded") return Boolean(member.overloaded) || Number(member.percent || 0) >= 100;
    if (filters.focus === "overdue") return Number(member.overdueTasks || 0) > 0;
    if (filters.focus === "available") return ["available", "normal"].includes(String(member.state || member.availability || "").toLowerCase()) && Number(member.percent || 0) < 75;
    if (filters.focus === "events") return Number(member.activeEvents || 0) > 0;
    return true;
  }), [members, filters]);
  const selectedMember = rows.find((member) => String(member.id) === String(selectedMemberId)) || rows[0] || null;
  const overloadedMembers = members.filter((member) => Boolean(member.overloaded) || Number(member.percent || 0) >= 100);
  const overdueMembers = members.filter((member) => Number(member.overdueTasks || 0) > 0);
  const availableMembers = members.filter((member) => ["available", "normal"].includes(String(member.state || member.availability || "").toLowerCase()) && Number(member.percent || 0) < 75);
  const eventOwners = members.filter((member) => Number(member.activeEvents || 0) > 0);
  const capacityRows = [...members].sort((left, right) => Number(right.percent || 0) - Number(left.percent || 0)).slice(0, 5);
  const readyMembers = [...availableMembers].sort((left, right) => Number(left.percent || 0) - Number(right.percent || 0)).slice(0, 6);
  useEffect(() => {
    if (!selectedMemberId && rows[0]?.id) setSelectedMemberId(rows[0].id);
    if (selectedMemberId && rows.length && !rows.some((member) => String(member.id) === String(selectedMemberId))) setSelectedMemberId(rows[0].id);
  }, [rows, selectedMemberId]);
  return /* @__PURE__ */ jsxs("div", { className: "studio-workspace studio-workspace--plane account-manager-admin-team-studio", "aria-labelledby": "account-manager-admin-team-title", children: [
    /* @__PURE__ */ jsxs("section", { className: "studio-command-hero account-manager-admin-team-hero", children: [
      /* @__PURE__ */ jsxs("div", { children: [
        /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Account Manager Admin" }),
        /* @__PURE__ */ jsx("h3", { id: "account-manager-admin-team-title", children: "Team command center" }),
        /* @__PURE__ */ jsx("p", { className: "studio-muted", children: "Monitor capacity, overdue load, active ownership, and assignment readiness in the same Studio queue style." })
      ] }),
      /* @__PURE__ */ jsx("div", { className: "studio-command-hero__stats", children: buildTeamStats(members).map(([label, value, helper]) => /* @__PURE__ */ jsxs("article", { className: "studio-command-stat", children: [
        /* @__PURE__ */ jsx("span", { children: label }),
        /* @__PURE__ */ jsx("strong", { children: value }),
        /* @__PURE__ */ jsx("small", { children: label === "Visible team" ? `${rows.length} filtered` : helper })
      ] }, label)) })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "studio-toolbar account-manager-admin-team-toolbar", children: [
      /* @__PURE__ */ jsxs("label", { children: [
        /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.search") }),
        /* @__PURE__ */ jsx("input", { value: filters.search, onChange: (event) => setFilters({ ...filters, search: event.target.value }), type: "search", placeholder: "Search member, email, state" })
      ] }),
      /* @__PURE__ */ jsxs("label", { children: [
        /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.status") }),
        /* @__PURE__ */ jsxs("select", { value: filters.state, onChange: (event) => setFilters({ ...filters, state: event.target.value, focus: "" }), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "All states" }),
          ["available", "normal", "high", "at_capacity"].map((state) => /* @__PURE__ */ jsx("option", { value: state, children: t(`accountManagerAdmin.workload.${state}`, { defaultValue: state.replaceAll("_", " ") }) }, state))
        ] })
      ] }),
      /* @__PURE__ */ jsxs("label", { children: [
        /* @__PURE__ */ jsx("span", { children: "Focus" }),
        /* @__PURE__ */ jsxs("select", { value: filters.focus, onChange: (event) => setFilters({ ...filters, focus: event.target.value, state: "" }), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "All focus" }),
          /* @__PURE__ */ jsx("option", { value: "overloaded", children: "At capacity" }),
          /* @__PURE__ */ jsx("option", { value: "overdue", children: "Overdue" }),
          /* @__PURE__ */ jsx("option", { value: "available", children: "Available" }),
          /* @__PURE__ */ jsx("option", { value: "events", children: "Event owners" })
        ] })
      ] }),
      /* @__PURE__ */ jsxs("label", { children: [
        /* @__PURE__ */ jsx("span", { children: "Capacity" }),
        /* @__PURE__ */ jsxs("select", { value: selectedMemberId || "", onChange: (event) => setSelectedMemberId(event.target.value), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "Select member" }),
          members.map((member) => /* @__PURE__ */ jsxs("option", { value: member.id, children: [
            member.name,
            " / ",
            clampPercent(member.percent),
            "%"
          ] }, member.id))
        ] })
      ] }),
      /* @__PURE__ */ jsxs("label", { children: [
        /* @__PURE__ */ jsx("span", { children: "Action" }),
        /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", onClick: onAssignTask, children: t("accountManagerAdmin.navigation.assignTask") })
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "studio-plane-layout", children: [
      /* @__PURE__ */ jsxs("aside", { className: "studio-plane-sidebar portal-panel", children: [
        /* @__PURE__ */ jsx("div", { className: "studio-drawer__header", children: /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Control room" }),
          /* @__PURE__ */ jsx("h3", { children: "Manager focus" })
        ] }) }),
        /* @__PURE__ */ jsxs("div", { className: "studio-focus-grid", children: [
          /* @__PURE__ */ jsxs("button", { type: "button", className: "studio-focus-card", onClick: () => setFilters((current) => ({ ...current, focus: current.focus === "overloaded" ? "" : "overloaded", state: "" })), children: [
            /* @__PURE__ */ jsx("span", { children: "At Capacity" }),
            /* @__PURE__ */ jsx("strong", { children: overloadedMembers.length })
          ] }),
          /* @__PURE__ */ jsxs("button", { type: "button", className: "studio-focus-card", onClick: () => setFilters((current) => ({ ...current, focus: current.focus === "overdue" ? "" : "overdue", state: "" })), children: [
            /* @__PURE__ */ jsx("span", { children: "Overdue" }),
            /* @__PURE__ */ jsx("strong", { children: overdueMembers.length })
          ] }),
          /* @__PURE__ */ jsxs("button", { type: "button", className: "studio-focus-card", onClick: () => setFilters((current) => ({ ...current, focus: current.focus === "available" ? "" : "available", state: "" })), children: [
            /* @__PURE__ */ jsx("span", { children: "Available" }),
            /* @__PURE__ */ jsx("strong", { children: availableMembers.length })
          ] }),
          /* @__PURE__ */ jsxs("button", { type: "button", className: "studio-focus-card", onClick: () => setFilters((current) => ({ ...current, focus: current.focus === "events" ? "" : "events", state: "" })), children: [
            /* @__PURE__ */ jsx("span", { children: "Event Owners" }),
            /* @__PURE__ */ jsx("strong", { children: eventOwners.length })
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "studio-plane-sidebar__groups", children: [
          /* @__PURE__ */ jsxs("div", { className: "studio-plane-group", children: [
            /* @__PURE__ */ jsx("strong", { children: "Views" }),
            /* @__PURE__ */ jsx("button", { type: "button", className: `studio-plane-group__item ${!filters.state && !filters.focus ? "studio-plane-group__item--active" : ""}`, onClick: () => setFilters((current) => ({ ...current, state: "", focus: "" })), children: "All team members" }),
            ["available", "normal", "high", "at_capacity"].map((state) => /* @__PURE__ */ jsx("button", { type: "button", className: `studio-plane-group__item ${filters.state === state ? "studio-plane-group__item--active" : ""}`, onClick: () => setFilters((current) => ({ ...current, state, focus: "" })), children: t(`accountManagerAdmin.workload.${state}`, { defaultValue: state.replaceAll("_", " ") }) }, state))
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "studio-plane-group", children: [
            /* @__PURE__ */ jsx("strong", { children: "Capacity" }),
            /* @__PURE__ */ jsx("div", { className: "studio-capacity-list", children: capacityRows.map((member) => /* @__PURE__ */ jsxs("button", { type: "button", className: `studio-capacity-item ${String(selectedMember?.id) === String(member.id) ? "studio-capacity-item--active" : ""}`, onClick: () => setSelectedMemberId(member.id), children: [
              /* @__PURE__ */ jsx("span", { className: "avatar studio-capacity-item__avatar", children: member.initials || getInitials(member.name) }),
              /* @__PURE__ */ jsxs("span", { children: [
                /* @__PURE__ */ jsx("strong", { children: member.name }),
                /* @__PURE__ */ jsxs("small", { children: [
                  clampPercent(member.percent),
                  "% capacity"
                ] })
              ] })
            ] }, member.id)) })
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsxs("section", { className: "studio-plane-main portal-panel", children: [
        /* @__PURE__ */ jsxs("div", { className: "studio-drawer__header", children: [
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Team queue" }),
            /* @__PURE__ */ jsx("h3", { children: filters.focus ? filters.focus.replaceAll("_", " ") : filters.state ? t(`accountManagerAdmin.workload.${filters.state}`, { defaultValue: filters.state.replaceAll("_", " ") }) : "All Account Managers" })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "studio-queue-health", children: [
            /* @__PURE__ */ jsxs("span", { children: [
              rows.length,
              " visible"
            ] }),
            /* @__PURE__ */ jsxs("span", { children: [
              overdueMembers.length,
              " overdue"
            ] }),
            /* @__PURE__ */ jsxs("span", { children: [
              overloadedMembers.length,
              " at capacity"
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "studio-plane-list account-manager-admin-team-list", children: [
          /* @__PURE__ */ jsxs("div", { className: "studio-plane-list__header", children: [
            /* @__PURE__ */ jsx("span", { children: "ID" }),
            /* @__PURE__ */ jsx("span", { children: "Member" }),
            /* @__PURE__ */ jsx("span", { children: "State" }),
            /* @__PURE__ */ jsx("span", { children: "Load" }),
            /* @__PURE__ */ jsx("span", { children: "Ownership" }),
            /* @__PURE__ */ jsx("span", {})
          ] }),
          rows.length ? rows.map((member) => {
            const selected = String(member.id) === String(selectedMember?.id);
            return /* @__PURE__ */ jsxs(
              "article",
              {
                className: `studio-plane-row ${selected ? "studio-plane-row--active" : ""} ${member.overloaded ? "account-manager-admin-team-row--overloaded" : ""}`,
                role: "button",
                tabIndex: 0,
                onClick: () => setSelectedMemberId(member.id),
                onKeyDown: (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedMemberId(member.id);
                  }
                },
                children: [
                  /* @__PURE__ */ jsx("span", { className: "studio-plane-row__id", children: member.initials || getInitials(member.name) }),
                  /* @__PURE__ */ jsxs("div", { className: "studio-plane-row__title", children: [
                    /* @__PURE__ */ jsx("strong", { children: member.name }),
                    /* @__PURE__ */ jsxs("small", { children: [
                      member.email || "No email",
                      " / ",
                      formatRole(member.role)
                    ] }),
                    /* @__PURE__ */ jsxs("div", { className: "studio-plane-row__signals", children: [
                      /* @__PURE__ */ jsxs("span", { className: "studio-plane-row__meta-tag", children: [
                        member.activeTasks || 0,
                        " active tasks"
                      ] }),
                      /* @__PURE__ */ jsxs("span", { className: "studio-plane-row__meta-tag", children: [
                        member.overdueTasks || 0,
                        " overdue"
                      ] }),
                      member.overloaded ? /* @__PURE__ */ jsx("span", { className: "status-pill status-pill--urgent", children: "At capacity" }) : null
                    ] }),
                    /* @__PURE__ */ jsx("div", { className: "studio-progress-bar studio-progress-bar--row", children: /* @__PURE__ */ jsx("span", { style: { width: `${clampPercent(member.percent)}%` } }) })
                  ] }),
                  /* @__PURE__ */ jsx(TeamStateBadge, { value: member.state || member.availability || "available" }),
                  /* @__PURE__ */ jsxs("span", { children: [
                    clampPercent(member.percent),
                    "%"
                  ] }),
                  /* @__PURE__ */ jsxs("span", { children: [
                    member.activeClients || 0,
                    " clients / ",
                    member.activeEvents || 0,
                    " events"
                  ] }),
                  /* @__PURE__ */ jsxs("div", { className: "studio-row-actions", children: [
                    /* @__PURE__ */ jsx("button", { type: "button", onClick: (event) => {
                      event.stopPropagation();
                      onOpenMember(member);
                    }, children: t("accountManagerAdmin.actions.view") }),
                    /* @__PURE__ */ jsx("button", { type: "button", onClick: (event) => {
                      event.stopPropagation();
                      onAssignTask();
                    }, children: "Assign" }),
                    /* @__PURE__ */ jsx("button", { type: "button", onClick: (event) => {
                      event.stopPropagation();
                      setFilters((current) => ({ ...current, focus: "overdue", state: "" }));
                    }, children: "Focus" })
                  ] })
                ]
              },
              member.id
            );
          }) : /* @__PURE__ */ jsx("p", { className: "studio-muted", children: t("accountManagerAdmin.states.noTeam", { defaultValue: "No team members found." }) })
        ] })
      ] }),
      /* @__PURE__ */ jsx("aside", { className: "studio-plane-detail", children: selectedMember ? /* @__PURE__ */ jsxs("section", { className: "portal-panel studio-plane-properties", children: [
        /* @__PURE__ */ jsx("div", { className: "studio-drawer__header", children: /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Member properties" }),
          /* @__PURE__ */ jsx("h3", { children: selectedMember.name })
        ] }) }),
        /* @__PURE__ */ jsxs("div", { className: "account-manager-admin-team-owner", children: [
          /* @__PURE__ */ jsx("span", { className: "avatar studio-capacity-item__avatar", children: selectedMember.initials || getInitials(selectedMember.name) }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("strong", { children: selectedMember.email || "No email" }),
            /* @__PURE__ */ jsx("small", { children: selectedMember.availability || "available" })
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "studio-plane-properties__grid", children: [
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "State" }),
            /* @__PURE__ */ jsx("strong", { children: t(`accountManagerAdmin.workload.${selectedMember.state}`, { defaultValue: selectedMember.state }) })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Capacity" }),
            /* @__PURE__ */ jsx("strong", { children: selectedMember.capacity || 100 })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Workload" }),
            /* @__PURE__ */ jsxs("strong", { children: [
              clampPercent(selectedMember.percent),
              "%"
            ] })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Score" }),
            /* @__PURE__ */ jsx("strong", { children: selectedMember.score || 0 })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Active Tasks" }),
            /* @__PURE__ */ jsx("strong", { children: selectedMember.activeTasks || 0 })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Overdue" }),
            /* @__PURE__ */ jsx("strong", { children: selectedMember.overdueTasks || 0 })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Clients" }),
            /* @__PURE__ */ jsx("strong", { children: selectedMember.activeClients || 0 })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Events" }),
            /* @__PURE__ */ jsx("strong", { children: selectedMember.activeEvents || 0 })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Requests" }),
            /* @__PURE__ */ jsx("strong", { children: selectedMember.studioRequests || 0 })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Reviews" }),
            /* @__PURE__ */ jsx("strong", { children: selectedMember.packageReviews || 0 })
          ] })
        ] }),
        /* @__PURE__ */ jsx("div", { className: "studio-progress-bar studio-progress-bar--detail", children: /* @__PURE__ */ jsx("span", { style: { width: `${clampPercent(selectedMember.percent)}%` } }) }),
        /* @__PURE__ */ jsxs("div", { className: "studio-plane-properties__copy", children: [
          /* @__PURE__ */ jsxs("p", { children: [
            /* @__PURE__ */ jsx("strong", { children: "Capacity formula:" }),
            " ",
            selectedMember.explanation || "No workload formula available."
          ] }),
          /* @__PURE__ */ jsxs("p", { children: [
            /* @__PURE__ */ jsx("strong", { children: "Latest activity:" }),
            " ",
            formatDateTime(selectedMember.lastActivityAt)
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "studio-actions", children: [
          /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", onClick: () => onOpenMember(selectedMember), children: t("accountManagerAdmin.actions.view") }),
          /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", onClick: onAssignTask, children: t("accountManagerAdmin.navigation.assignTask") })
        ] })
      ] }) : /* @__PURE__ */ jsxs("section", { className: "portal-panel", children: [
        /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Member detail" }),
        /* @__PURE__ */ jsx("h3", { children: "Select a member" }),
        /* @__PURE__ */ jsx("p", { className: "studio-muted", children: "Choose a row to inspect workload, capacity, ownership, and activity." })
      ] }) })
    ] }),
    /* @__PURE__ */ jsxs("section", { className: "portal-panel studio-done-tasks account-manager-admin-team-ready", children: [
      /* @__PURE__ */ jsxs("div", { className: "studio-drawer__header", children: [
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Ready capacity" }),
          /* @__PURE__ */ jsx("h3", { children: "Available Account Managers" }),
          /* @__PURE__ */ jsx("p", { className: "studio-muted", children: "This mirrors the completed-work band on Studio Admin tasks, but shows people who can receive work now." })
        ] }),
        /* @__PURE__ */ jsxs("button", { type: "button", className: "text-button", onClick: () => setFilters((current) => ({ ...current, focus: "available", state: "" })), children: [
          readyMembers.length,
          " ready"
        ] })
      ] }),
      /* @__PURE__ */ jsx("div", { className: "studio-done-tasks__list", children: readyMembers.length ? readyMembers.map((member) => /* @__PURE__ */ jsxs("button", { type: "button", className: "studio-done-task", onClick: () => setSelectedMemberId(member.id), children: [
        /* @__PURE__ */ jsx("span", { className: "studio-done-task__check", children: member.initials || getInitials(member.name) }),
        /* @__PURE__ */ jsxs("span", { children: [
          /* @__PURE__ */ jsx("strong", { children: member.name }),
          /* @__PURE__ */ jsxs("small", { children: [
            clampPercent(member.percent),
            "% workload / ",
            member.activeTasks || 0,
            " active tasks"
          ] })
        ] }),
        /* @__PURE__ */ jsxs("span", { children: [
          member.activeClients || 0,
          " clients"
        ] })
      ] }, member.id)) : /* @__PURE__ */ jsx("p", { className: "studio-muted", children: "No available Account Managers match the current capacity rules." }) })
    ] })
  ] });
}
const taskColumns = (t) => [
  { key: "taskNumber", label: "#" },
  { key: "title", label: t("accountManagerAdmin.labels.title") },
  { key: "assigneeName", label: t("accountManagerAdmin.labels.assignee") },
  { key: "priority", label: t("accountManagerAdmin.labels.priority"), render: (value) => /* @__PURE__ */ jsx(AdminStatus, { value }) },
  { key: "status", label: t("accountManagerAdmin.labels.status"), render: (value) => /* @__PURE__ */ jsx(AdminStatus, { value }) },
  { key: "dueDate", label: t("accountManagerAdmin.labels.deadline") },
  { key: "progress", label: t("accountManagerAdmin.labels.progress"), render: (value) => `${value || 0}%` }
];
function isPastDue(value) {
  if (!value) return false;
  const due = /* @__PURE__ */ new Date(`${String(value).slice(0, 10)}T23:59:59`);
  return Number.isFinite(due.getTime()) && due.getTime() < Date.now();
}
function formatTaskDate(value) {
  if (!value) return "No deadline";
  return new Date(value).toLocaleDateString();
}
function taskStatusLabel(value) {
  return String(value || "draft").replaceAll("_", " ");
}
function activeTask(task) {
  return !["completed", "approved", "delivered", "cancelled", "archived"].includes(String(task.status || "").toLowerCase());
}
function taskMatchesFilters(task, filters) {
  const search = filters.search.trim().toLowerCase();
  if (search && ![task.title, task.taskNumber, task.assigneeName, task.instructions, task.clientId, task.eventId].some((value) => String(value || "").toLowerCase().includes(search))) return false;
  if (filters.status === "overdue") return activeTask(task) && isPastDue(task.dueDate);
  if (filters.status === "high") return ["high", "urgent"].includes(String(task.priority || "").toLowerCase());
  if (filters.status && filters.status !== "all" && String(task.status || "").toLowerCase() !== filters.status) return false;
  if (filters.assignee && !(task.assigneeUserIds || [task.assigneeUserId]).some((id) => String(id || "") === String(filters.assignee))) return false;
  if (filters.priority && String(task.priority || "").toLowerCase() !== filters.priority) return false;
  return true;
}
function AccountManagerAdminTaskStudioView({ tasks, team, initialView, onViewChange, onOpenTask, onCreateTask }) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState({ search: "", status: initialView || "active", assignee: "", priority: "" });
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const rows = useMemo(() => tasks.filter((task) => taskMatchesFilters(task, filters)), [tasks, filters]);
  const visibleActive = rows.filter(activeTask);
  const overdue = tasks.filter((task) => activeTask(task) && isPastDue(task.dueDate));
  const review = tasks.filter((task) => ["ready_for_review", "in_review", "waiting_for_review"].includes(String(task.status || "").toLowerCase()));
  const highPriority = tasks.filter((task) => ["high", "urgent"].includes(String(task.priority || "").toLowerCase()));
  const selectedTask = rows.find((task) => String(task.id) === String(selectedTaskId)) || rows[0] || null;
  const capacityRows = team.map((member) => ({
    ...member,
    activeCount: tasks.filter((task) => activeTask(task) && (task.assigneeUserIds || [task.assigneeUserId]).some((id) => String(id || "") === String(member.id))).length
  })).sort((left, right) => right.activeCount - left.activeCount).slice(0, 5);
  useEffect(() => {
    if (!selectedTaskId && rows[0]?.id) setSelectedTaskId(rows[0].id);
    if (selectedTaskId && rows.length && !rows.some((task) => String(task.id) === String(selectedTaskId))) setSelectedTaskId(rows[0].id);
  }, [rows, selectedTaskId]);
  function setStatus(status, nextView = status) {
    setFilters((current) => ({ ...current, status }));
    if (["active", "completed", "cancelled", "archived"].includes(nextView)) onViewChange(nextView);
  }
  const summaryCards = [
    ["Visible Work", rows.length, "Filtered task load"],
    ["Active Open", visibleActive.length, "Needs movement"],
    ["Overdue", overdue.length, "Past deadline"],
    ["High Priority", highPriority.length, "High or urgent"]
  ];
  return /* @__PURE__ */ jsxs("div", { className: "studio-workspace studio-workspace--plane account-manager-admin-task-studio", children: [
    /* @__PURE__ */ jsxs("section", { className: "studio-command-hero account-manager-admin-task-hero", children: [
      /* @__PURE__ */ jsxs("div", { children: [
        /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Account Manager Admin" }),
        /* @__PURE__ */ jsx("h3", { children: "Department task command center" }),
        /* @__PURE__ */ jsx("p", { className: "studio-muted", children: "Review workload, priority, ownership, and deadlines from one Studio-style queue." })
      ] }),
      /* @__PURE__ */ jsx("div", { className: "studio-command-hero__stats", children: summaryCards.map(([label, value, helper]) => /* @__PURE__ */ jsxs("article", { className: "studio-command-stat", children: [
        /* @__PURE__ */ jsx("span", { children: label }),
        /* @__PURE__ */ jsx("strong", { children: value }),
        /* @__PURE__ */ jsx("small", { children: helper })
      ] }, label)) })
    ] }),
    /* @__PURE__ */ jsxs("form", { className: "portal-panel admin-task-studio-filters", onSubmit: (event) => event.preventDefault(), children: [
      /* @__PURE__ */ jsxs("label", { className: "field", children: [
        /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.search") }),
        /* @__PURE__ */ jsx("input", { value: filters.search, onChange: (event) => setFilters({ ...filters, search: event.target.value }), type: "search" })
      ] }),
      /* @__PURE__ */ jsxs("label", { className: "field", children: [
        /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.assignee") }),
        /* @__PURE__ */ jsxs("select", { value: filters.assignee, onChange: (event) => setFilters({ ...filters, assignee: event.target.value }), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "All" }),
          team.map((member) => /* @__PURE__ */ jsx("option", { value: member.id, children: member.name }, member.id))
        ] })
      ] }),
      /* @__PURE__ */ jsxs("label", { className: "field", children: [
        /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.priority") }),
        /* @__PURE__ */ jsxs("select", { value: filters.priority, onChange: (event) => setFilters({ ...filters, priority: event.target.value }), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "All" }),
          ["low", "normal", "high", "urgent"].map((priority) => /* @__PURE__ */ jsx("option", { value: priority, children: priority }, priority))
        ] })
      ] }),
      /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", onClick: onCreateTask, children: t("accountManagerAdmin.navigation.assignTask") })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "studio-plane-layout", children: [
      /* @__PURE__ */ jsxs("aside", { className: "studio-plane-sidebar portal-panel", children: [
        /* @__PURE__ */ jsx("div", { className: "studio-drawer__header", children: /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Control room" }),
          /* @__PURE__ */ jsx("h3", { children: "Manager focus" })
        ] }) }),
        /* @__PURE__ */ jsxs("div", { className: "studio-focus-grid", children: [
          /* @__PURE__ */ jsxs("button", { type: "button", className: "studio-focus-card", onClick: () => setStatus("overdue"), children: [
            /* @__PURE__ */ jsx("span", { children: "Overdue" }),
            /* @__PURE__ */ jsx("strong", { children: overdue.length })
          ] }),
          /* @__PURE__ */ jsxs("button", { type: "button", className: "studio-focus-card", onClick: () => setStatus("high"), children: [
            /* @__PURE__ */ jsx("span", { children: "High Priority" }),
            /* @__PURE__ */ jsx("strong", { children: highPriority.length })
          ] }),
          /* @__PURE__ */ jsxs("button", { type: "button", className: "studio-focus-card", onClick: () => setStatus("ready_for_review"), children: [
            /* @__PURE__ */ jsx("span", { children: "Review" }),
            /* @__PURE__ */ jsx("strong", { children: review.length })
          ] }),
          /* @__PURE__ */ jsxs("button", { type: "button", className: "studio-focus-card", disabled: true, children: [
            /* @__PURE__ */ jsx("span", { children: "Visible" }),
            /* @__PURE__ */ jsx("strong", { children: rows.length })
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "studio-plane-sidebar__groups", children: [
          /* @__PURE__ */ jsxs("div", { className: "studio-plane-group", children: [
            /* @__PURE__ */ jsx("strong", { children: "Views" }),
            ["active", "completed", "cancelled", "archived"].map((view) => /* @__PURE__ */ jsx("button", { type: "button", className: `studio-plane-group__item ${filters.status === view ? "studio-plane-group__item--active" : ""}`, onClick: () => setStatus(view), children: t(`accountManagerAdmin.views.${view}`) }, view))
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "studio-plane-group", children: [
            /* @__PURE__ */ jsx("strong", { children: "Capacity" }),
            /* @__PURE__ */ jsx("div", { className: "studio-capacity-list", children: capacityRows.map((member) => /* @__PURE__ */ jsxs("button", { type: "button", className: `studio-capacity-item ${String(filters.assignee) === String(member.id) ? "studio-capacity-item--active" : ""}`, onClick: () => setFilters((current) => ({ ...current, assignee: String(current.assignee) === String(member.id) ? "" : member.id })), children: [
              /* @__PURE__ */ jsx("span", { className: "avatar studio-capacity-item__avatar", children: member.initials || getInitials(member.name) }),
              /* @__PURE__ */ jsxs("span", { children: [
                /* @__PURE__ */ jsx("strong", { children: member.name }),
                /* @__PURE__ */ jsxs("small", { children: [
                  member.activeCount,
                  " active items"
                ] })
              ] })
            ] }, member.id)) })
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsxs("section", { className: "studio-plane-main portal-panel", children: [
        /* @__PURE__ */ jsxs("div", { className: "studio-drawer__header", children: [
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Production queue" }),
            /* @__PURE__ */ jsx("h3", { children: filters.status === "overdue" ? "Overdue work" : filters.status === "high" ? "High priority work" : t(`accountManagerAdmin.views.${filters.status}`, { defaultValue: "All work items" }) })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "studio-queue-health", children: [
            /* @__PURE__ */ jsxs("span", { children: [
              rows.length,
              " visible"
            ] }),
            /* @__PURE__ */ jsxs("span", { children: [
              review.length,
              " review"
            ] }),
            /* @__PURE__ */ jsxs("span", { children: [
              overdue.length,
              " overdue"
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "studio-plane-list", children: [
          /* @__PURE__ */ jsxs("div", { className: "studio-plane-list__header", children: [
            /* @__PURE__ */ jsx("span", { children: "#" }),
            /* @__PURE__ */ jsx("span", { children: "Title" }),
            /* @__PURE__ */ jsx("span", { children: "Status" }),
            /* @__PURE__ */ jsx("span", { children: "Priority" }),
            /* @__PURE__ */ jsx("span", { children: "Assignee" }),
            /* @__PURE__ */ jsx("span", {})
          ] }),
          rows.length ? rows.map((task) => /* @__PURE__ */ jsxs("article", { className: `studio-plane-row ${String(task.id) === String(selectedTask?.id) ? "studio-plane-row--active" : ""}`, role: "button", tabIndex: 0, onClick: () => setSelectedTaskId(task.id), onKeyDown: (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setSelectedTaskId(task.id);
            }
          }, children: [
            /* @__PURE__ */ jsx("span", { className: "studio-plane-row__id", children: task.taskNumber || task.id }),
            /* @__PURE__ */ jsxs("div", { className: "studio-plane-row__title", children: [
              /* @__PURE__ */ jsx("strong", { children: task.title }),
              /* @__PURE__ */ jsxs("small", { children: [
                task.clientId || "Internal",
                " / ",
                task.eventId || "No event"
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "studio-plane-row__signals", children: [
                /* @__PURE__ */ jsx("span", { className: "studio-plane-row__meta-tag", children: task.taskType || "task" }),
                /* @__PURE__ */ jsxs("span", { className: "studio-plane-row__meta-tag", children: [
                  "Due ",
                  formatTaskDate(task.dueDate)
                ] }),
                activeTask(task) && isPastDue(task.dueDate) ? /* @__PURE__ */ jsx("span", { className: "status-pill status-pill--urgent", children: "Overdue" }) : null
              ] }),
              /* @__PURE__ */ jsx("div", { className: "studio-progress-bar studio-progress-bar--row", children: /* @__PURE__ */ jsx("span", { style: { width: `${clampPercent(task.progress)}%` } }) })
            ] }),
            /* @__PURE__ */ jsx(AdminStatus, { value: task.status }),
            /* @__PURE__ */ jsx(AdminStatus, { value: task.priority || "normal" }),
            /* @__PURE__ */ jsx("span", { children: task.assigneeName || "Unassigned" }),
            /* @__PURE__ */ jsx("div", { className: "studio-row-actions", children: /* @__PURE__ */ jsx("button", { type: "button", onClick: (event) => {
              event.stopPropagation();
              onOpenTask(task);
            }, children: t("accountManagerAdmin.actions.view") }) })
          ] }, task.id)) : /* @__PURE__ */ jsx("p", { className: "studio-muted", children: t("accountManagerAdmin.states.taskEmpty") })
        ] })
      ] }),
      /* @__PURE__ */ jsx("aside", { className: "studio-plane-detail", children: selectedTask ? /* @__PURE__ */ jsxs("section", { className: "portal-panel studio-plane-properties", children: [
        /* @__PURE__ */ jsx("div", { className: "studio-drawer__header", children: /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Task properties" }),
          /* @__PURE__ */ jsx("h3", { children: selectedTask.title })
        ] }) }),
        /* @__PURE__ */ jsxs("div", { className: "studio-plane-properties__grid", children: [
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Status" }),
            /* @__PURE__ */ jsx("strong", { children: taskStatusLabel(selectedTask.status) })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Assignee" }),
            /* @__PURE__ */ jsx("strong", { children: selectedTask.assigneeName || "Unassigned" })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Priority" }),
            /* @__PURE__ */ jsx("strong", { children: selectedTask.priority || "normal" })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Deadline" }),
            /* @__PURE__ */ jsx("strong", { children: formatTaskDate(selectedTask.dueDate) })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Progress" }),
            /* @__PURE__ */ jsxs("strong", { children: [
              clampPercent(selectedTask.progress),
              "%"
            ] })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("span", { children: "Effort" }),
            /* @__PURE__ */ jsx("strong", { children: selectedTask.estimatedEffort || 0 })
          ] })
        ] }),
        /* @__PURE__ */ jsx("div", { className: "studio-progress-bar studio-progress-bar--detail", children: /* @__PURE__ */ jsx("span", { style: { width: `${clampPercent(selectedTask.progress)}%` } }) }),
        /* @__PURE__ */ jsxs("div", { className: "studio-plane-properties__copy", children: [
          /* @__PURE__ */ jsxs("p", { children: [
            /* @__PURE__ */ jsx("strong", { children: "Instructions:" }),
            " ",
            selectedTask.instructions || "No instructions added."
          ] }),
          /* @__PURE__ */ jsxs("p", { children: [
            /* @__PURE__ */ jsx("strong", { children: "Task type:" }),
            " ",
            String(selectedTask.taskType || "other").replaceAll("_", " ")
          ] })
        ] }),
        /* @__PURE__ */ jsx("div", { className: "studio-actions", children: /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", onClick: () => onOpenTask(selectedTask), children: t("accountManagerAdmin.actions.view") }) })
      ] }) : /* @__PURE__ */ jsxs("section", { className: "portal-panel", children: [
        /* @__PURE__ */ jsx("p", { className: "eyebrow", children: "Task detail" }),
        /* @__PURE__ */ jsx("h3", { children: "Select a task" }),
        /* @__PURE__ */ jsx("p", { className: "studio-muted", children: "Choose a row to inspect workload, assignee, deadline, and instructions." })
      ] }) })
    ] })
  ] });
}
export function AccountManagerAdminTasksPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [view, setView] = useState("active");
  const resource = useAdminResource(() => accountManagerAdminApi.tasks({ view, pageSize: 100 }), view);
  const team = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), "tasks-team");
  const tasks = adminItems(resource.data);
  const members = adminItems(team.data);
  return /* @__PURE__ */ jsx(AdminPage, { title: t("accountManagerAdmin.pages.tasks"), description: t("accountManagerAdmin.descriptions.tasks"), actions: /* @__PURE__ */ jsx("button", { className: "primary-button", type: "button", onClick: () => navigate("/account-manager-admin/tasks/assign"), children: t("accountManagerAdmin.actions.create") }), children: /* @__PURE__ */ jsx(AdminResourceState, { resource, emptyMessage: t("accountManagerAdmin.states.taskEmpty"), children: /* @__PURE__ */ jsx(AccountManagerAdminTaskStudioView, { tasks, team: members, initialView: view, onViewChange: setView, onOpenTask: (row) => navigate(`/account-manager-admin/tasks/${row.id}`), onCreateTask: () => navigate("/account-manager-admin/tasks/assign") }) }) });
}
export function AccountManagerAdminTaskDetailPage({ taskId }) {
  const { t } = useTranslation();
  const resource = useAdminResource(() => accountManagerAdminApi.task(taskId), taskId);
  const action = useAdminAction();
  const execute = async (operation, message) => {
    const result = await action.run(operation, message);
    if (result) resource.retry();
  };
  return /* @__PURE__ */ jsx(AdminPage, { title: resource.data?.title || t("accountManagerAdmin.pages.taskDetail"), description: resource.data?.taskNumber, children: /* @__PURE__ */ jsx(AdminResourceState, { resource, children: resource.data ? /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx(AdminActionMessage, { action }),
    /* @__PURE__ */ jsx(AdminSection, { title: t("accountManagerAdmin.pages.taskDetail"), actions: /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", disabled: action.pending, onClick: () => execute(() => accountManagerAdminApi.completeTask(taskId), t("accountManagerAdmin.messages.taskUpdated")), children: t("accountManagerAdmin.actions.complete") }),
      ["completed", "approved", "delivered"].includes(resource.data.status) ? /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", onClick: () => {
        const reason = window.prompt(t("accountManagerAdmin.labels.reason"));
        if (reason) execute(() => accountManagerAdminApi.reopenTask(taskId, reason), t("accountManagerAdmin.messages.taskUpdated"));
      }, children: t("accountManagerAdmin.actions.reopen") }) : null,
      /* @__PURE__ */ jsx("button", { className: "text-button", type: "button", onClick: () => execute(() => accountManagerAdminApi.archiveTask(taskId), t("accountManagerAdmin.messages.taskUpdated")), children: t("accountManagerAdmin.actions.archive") })
    ] }), children: /* @__PURE__ */ jsx("dl", { className: "admin-detail-list", children: Object.entries(resource.data).filter(([key, value]) => key !== "history" && typeof value !== "object").map(([key, value]) => /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("dt", { children: key.replaceAll(/([A-Z])/g, " $1") }),
      /* @__PURE__ */ jsx("dd", { children: String(value ?? "\u2014") })
    ] }, key)) }) }),
    /* @__PURE__ */ jsx(AdminSection, { title: "Status history", children: /* @__PURE__ */ jsx(AdminTable, { rows: resource.data.history || [], columns: [{ key: "previousStatus", label: "Previous" }, { key: "newStatus", label: "New" }, { key: "reason", label: t("accountManagerAdmin.labels.reason") }, { key: "createdAt", label: "Date" }] }) })
  ] }) : null }) });
}
export function AccountManagerAdminAssignTaskPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const action = useAdminAction();
  const team = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), "assign-team");
  const clients = useAdminResource(() => accountManagerAdminApi.clients({ pageSize: 100 }), "assign-clients");
  const events = useAdminResource(() => accountManagerAdminApi.events({ pageSize: 100 }), "assign-events");
  const [form, setForm] = useState({ title: "", taskType: "other", clientId: "", eventId: "", assigneeUserIds: [], priority: "normal", dueDate: "", instructions: "", estimatedEffort: "" });
  const selectedMembers = adminItems(team.data).filter((member) => form.assigneeUserIds.includes(String(member.id)));
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const toggleAssignee = (memberId) => setForm((current) => ({
    ...current,
    assigneeUserIds: current.assigneeUserIds.includes(String(memberId)) ? current.assigneeUserIds.filter((id) => id !== String(memberId)) : [...current.assigneeUserIds, String(memberId)]
  }));
  const submit = async (saveDraft = false) => {
    const result = await action.run(() => accountManagerAdminApi.createTask({ ...form, saveDraft }), t("accountManagerAdmin.messages.taskCreated"));
    if (result?.task?.id) navigate(`/account-manager-admin/tasks/${result.task.id}`);
  };
  return /* @__PURE__ */ jsxs(AdminPage, { title: t("accountManagerAdmin.pages.assignTask"), description: t("accountManagerAdmin.descriptions.assignTask"), children: [
    /* @__PURE__ */ jsx(AdminActionMessage, { action }),
    /* @__PURE__ */ jsxs("div", { className: "admin-assignment-layout", children: [
      /* @__PURE__ */ jsxs("form", { className: "portal-panel admin-form", onSubmit: (event) => {
        event.preventDefault();
        submit(false);
      }, children: [
        /* @__PURE__ */ jsxs("label", { className: "field", children: [
          /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.title") }),
          /* @__PURE__ */ jsx("input", { required: true, value: form.title, onChange: set("title") })
        ] }),
        /* @__PURE__ */ jsxs("label", { className: "field", children: [
          /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.taskType") }),
          /* @__PURE__ */ jsx("select", { value: form.taskType, onChange: set("taskType"), children: ["client_follow_up", "create_event_brief", "upload_photographer_images", "create_studio_request", "provide_missing_information", "review_published_package", "request_media_update", "prepare_proposal", "client_delivery", "photographer_follow_up", "internal_coordination", "other"].map((value) => /* @__PURE__ */ jsx("option", { value, children: value.replaceAll("_", " ") }, value)) })
        ] }),
        /* @__PURE__ */ jsxs("fieldset", { className: "field admin-assignee-picker", children: [
          /* @__PURE__ */ jsx("legend", { children: t("accountManagerAdmin.labels.assignee") }),
          adminItems(team.data).map((member) => /* @__PURE__ */ jsxs("label", { className: "admin-assignee-picker__option", children: [
            /* @__PURE__ */ jsx("input", { type: "checkbox", checked: form.assigneeUserIds.includes(String(member.id)), onChange: () => toggleAssignee(member.id) }),
            /* @__PURE__ */ jsxs("span", { children: [
              member.name,
              " \xB7 ",
              t(`accountManagerAdmin.workload.${member.state}`)
            ] })
          ] }, member.id)),
          !form.assigneeUserIds.length ? /* @__PURE__ */ jsx("small", { className: "message--warning", children: t("accountManagerAdmin.labels.assigneeRequired", { defaultValue: "Select at least one assignee." }) }) : null
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "field-grid", children: [
          /* @__PURE__ */ jsxs("label", { className: "field", children: [
            /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.client") }),
            /* @__PURE__ */ jsxs("select", { value: form.clientId, onChange: set("clientId"), children: [
              /* @__PURE__ */ jsx("option", { value: "", children: "\u2014" }),
              adminItems(clients.data).map((item) => /* @__PURE__ */ jsx("option", { value: item.id, children: item.name }, item.id))
            ] })
          ] }),
          /* @__PURE__ */ jsxs("label", { className: "field", children: [
            /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.event") }),
            /* @__PURE__ */ jsxs("select", { value: form.eventId, onChange: set("eventId"), children: [
              /* @__PURE__ */ jsx("option", { value: "", children: "\u2014" }),
              adminItems(events.data).map((item) => /* @__PURE__ */ jsx("option", { value: item.id, children: item.name }, item.id))
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "field-grid", children: [
          /* @__PURE__ */ jsxs("label", { className: "field", children: [
            /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.priority") }),
            /* @__PURE__ */ jsx("select", { value: form.priority, onChange: set("priority"), children: ["low", "normal", "high", "urgent"].map((value) => /* @__PURE__ */ jsx("option", { value, children: value }, value)) })
          ] }),
          /* @__PURE__ */ jsxs("label", { className: "field", children: [
            /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.deadline") }),
            /* @__PURE__ */ jsx("input", { required: true, type: "date", value: form.dueDate, onChange: set("dueDate") })
          ] })
        ] }),
        /* @__PURE__ */ jsxs("label", { className: "field", children: [
          /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.instructions") }),
          /* @__PURE__ */ jsx("textarea", { required: true, rows: "5", value: form.instructions, onChange: set("instructions") })
        ] }),
        /* @__PURE__ */ jsxs("label", { className: "field", children: [
          /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.estimatedEffort") }),
          /* @__PURE__ */ jsx("input", { min: "0", type: "number", value: form.estimatedEffort, onChange: set("estimatedEffort") })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "studio-actions", children: [
          /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", onClick: () => submit(true), children: t("accountManagerAdmin.actions.saveDraft") }),
          /* @__PURE__ */ jsx("button", { className: "primary-button", disabled: action.pending || !form.assigneeUserIds.length, type: "submit", children: t("accountManagerAdmin.actions.assignNow") })
        ] })
      ] }),
      /* @__PURE__ */ jsx("aside", { className: "portal-panel admin-workload-preview", "aria-live": "polite", children: selectedMembers.length ? selectedMembers.map((member) => /* @__PURE__ */ jsxs("div", { className: "admin-workload-preview__member", children: [
        /* @__PURE__ */ jsx("h3", { children: member.name }),
        /* @__PURE__ */ jsx("strong", { children: t(`accountManagerAdmin.workload.${member.state}`) }),
        /* @__PURE__ */ jsx("progress", { max: "100", value: Math.min(100, member.percent || 0) }),
        /* @__PURE__ */ jsxs("dl", { children: [
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("dt", { children: t("accountManagerAdmin.labels.activeTasks") }),
            /* @__PURE__ */ jsx("dd", { children: member.activeTasks })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("dt", { children: t("accountManagerAdmin.labels.overdueTasks") }),
            /* @__PURE__ */ jsx("dd", { children: member.overdueTasks })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("dt", { children: t("accountManagerAdmin.labels.activeEvents") }),
            /* @__PURE__ */ jsx("dd", { children: member.activeEvents })
          ] })
        ] }),
        member.overloaded ? /* @__PURE__ */ jsx("p", { className: "message--warning", role: "alert", children: t("accountManagerAdmin.workload.warning") }) : null
      ] }, member.id)) : /* @__PURE__ */ jsx("p", { children: t("accountManagerAdmin.descriptions.assignTask") }) })
    ] })
  ] });
}
export function AccountManagerAdminTeamPage({ userId }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const resource = useAdminResource(() => userId ? accountManagerAdminApi.teamMember(userId) : accountManagerAdminApi.team({ pageSize: 100 }), userId || "team");
  if (userId) {
    const member = resource.data;
    return /* @__PURE__ */ jsx(AdminPage, { title: member?.name || t("accountManagerAdmin.pages.member"), description: t("accountManagerAdmin.descriptions.team"), actions: /* @__PURE__ */ jsx("button", { className: "secondary-button", type: "button", onClick: () => navigate("/account-manager-admin/team"), children: t("accountManagerAdmin.pages.team") }), children: /* @__PURE__ */ jsx(AdminResourceState, { resource, children: member ? /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx(AccountManagerAdminTeamStudioView, { members: [member], onOpenMember: () => {
      }, onAssignTask: () => navigate("/account-manager-admin/tasks/assign") }),
      /* @__PURE__ */ jsx(AdminSection, { title: t("accountManagerAdmin.pages.tasks"), children: /* @__PURE__ */ jsx(AdminTable, { rows: member.tasks || [], columns: taskColumns(t), onOpen: (row) => navigate(`/account-manager-admin/tasks/${row.id}`) }) })
    ] }) : null }) });
  }
  const members = adminItems(resource.data);
  return /* @__PURE__ */ jsx(AdminPage, { title: t("accountManagerAdmin.pages.team"), description: t("accountManagerAdmin.descriptions.team"), children: /* @__PURE__ */ jsx(AdminResourceState, { resource, children: /* @__PURE__ */ jsx(AccountManagerAdminTeamStudioView, { members, onOpenMember: (member) => navigate(`/account-manager-admin/team/${member.id}`), onAssignTask: () => navigate("/account-manager-admin/tasks/assign") }) }) });
}
export function AccountManagerAdminAssignmentsPage() {
  const { t } = useTranslation();
  const action = useAdminAction();
  const assignments = useAdminResource(() => accountManagerAdminApi.assignments({ pageSize: 100 }), "assignments");
  const team = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), "assignment-team");
  const clients = useAdminResource(() => accountManagerAdminApi.clients({ pageSize: 100 }), "assignment-clients");
  const events = useAdminResource(() => accountManagerAdminApi.events({ pageSize: 100 }), "assignment-events");
  const [kind, setKind] = useState("client");
  const [resourceId, setResourceId] = useState("");
  const [accountManagerId, setAccountManagerId] = useState("");
  const [reason, setReason] = useState("");
  const resources = kind === "client" ? adminItems(clients.data) : adminItems(events.data);
  const current = resources.find((item) => String(item.id) === String(resourceId));
  const submit = async () => {
    const reassign = Boolean(current?.accountManagerUserId || current?.primaryAccountManagerId);
    const result = await action.run(() => kind === "client" ? accountManagerAdminApi.assignClient(resourceId, { accountManagerId, reason }, reassign) : accountManagerAdminApi.assignEvent(resourceId, { accountManagerId, reason }, reassign), t("accountManagerAdmin.messages.assignmentUpdated"));
    if (result) {
      assignments.retry();
      clients.retry();
      events.retry();
    }
  };
  return /* @__PURE__ */ jsxs(AdminPage, { title: t("accountManagerAdmin.pages.assignments"), description: t("accountManagerAdmin.descriptions.assignments"), children: [
    /* @__PURE__ */ jsx(AdminActionMessage, { action }),
    /* @__PURE__ */ jsxs("form", { className: "portal-panel admin-inline-form", onSubmit: (event) => {
      event.preventDefault();
      submit();
    }, children: [
      /* @__PURE__ */ jsxs("label", { className: "field", children: [
        /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.view") }),
        /* @__PURE__ */ jsxs("select", { value: kind, onChange: (event) => {
          setKind(event.target.value);
          setResourceId("");
        }, children: [
          /* @__PURE__ */ jsx("option", { value: "client", children: t("accountManagerAdmin.labels.client") }),
          /* @__PURE__ */ jsx("option", { value: "event", children: t("accountManagerAdmin.labels.event") })
        ] })
      ] }),
      /* @__PURE__ */ jsxs("label", { className: "field", children: [
        /* @__PURE__ */ jsx("span", { children: kind === "client" ? t("accountManagerAdmin.labels.client") : t("accountManagerAdmin.labels.event") }),
        /* @__PURE__ */ jsxs("select", { required: true, value: resourceId, onChange: (event) => setResourceId(event.target.value), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "\u2014" }),
          resources.map((item) => /* @__PURE__ */ jsx("option", { value: item.id, children: item.name }, item.id))
        ] })
      ] }),
      /* @__PURE__ */ jsxs("label", { className: "field", children: [
        /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.assignee") }),
        /* @__PURE__ */ jsxs("select", { required: true, value: accountManagerId, onChange: (event) => setAccountManagerId(event.target.value), children: [
          /* @__PURE__ */ jsx("option", { value: "", children: "\u2014" }),
          adminItems(team.data).map((member) => /* @__PURE__ */ jsxs("option", { value: member.id, children: [
            member.name,
            " \xB7 ",
            t(`accountManagerAdmin.workload.${member.state}`)
          ] }, member.id))
        ] })
      ] }),
      /* @__PURE__ */ jsxs("label", { className: "field", children: [
        /* @__PURE__ */ jsx("span", { children: t("accountManagerAdmin.labels.reason") }),
        /* @__PURE__ */ jsx("input", { required: Boolean(current?.accountManagerUserId), value: reason, onChange: (event) => setReason(event.target.value) })
      ] }),
      /* @__PURE__ */ jsx("button", { className: "primary-button", disabled: action.pending, type: "submit", children: current?.accountManagerUserId ? t("accountManagerAdmin.actions.reassign") : t("accountManagerAdmin.actions.assign") })
    ] }),
    /* @__PURE__ */ jsx(AdminResourceState, { resource: assignments, emptyMessage: t("accountManagerAdmin.states.assignmentEmpty"), children: /* @__PURE__ */ jsx(AdminTable, { rows: adminItems(assignments.data), columns: [{ key: "status", label: t("accountManagerAdmin.labels.status"), render: (value) => /* @__PURE__ */ jsx(AdminStatus, { value }) }, { key: "clientId", label: t("accountManagerAdmin.labels.client") }, { key: "eventId", label: t("accountManagerAdmin.labels.event") }, { key: "accountManagerName", label: t("accountManagerAdmin.labels.assignee") }, { key: "assignedAt", label: "Assigned" }, { key: "reason", label: t("accountManagerAdmin.labels.reason") }] }) })
  ] });
}
