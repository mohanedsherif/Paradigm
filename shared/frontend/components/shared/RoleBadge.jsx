import { roleLabels } from '@departments/registry.js';
import { useTranslation } from 'react-i18next';

export function RoleBadge({ role }) {
  const { t } = useTranslation();
  const fallback = roleLabels[role] || role || t('roles.unknown');
  return <span className="role-badge">{role ? t(`roles.${role}`, { defaultValue: fallback }) : fallback}</span>;
}
