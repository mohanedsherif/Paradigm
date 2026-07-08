import { roleLabels } from '@departments/registry.js';

export function RoleBadge({ role }) {
  return <span className="role-badge">{roleLabels[role] || role || 'Unknown role'}</span>;
}
