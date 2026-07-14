import { useTranslation } from 'react-i18next';
import { usePreferences } from '../providers/PreferencesProvider.jsx';
export function LanguageSwitcher() { const { t } = useTranslation(); const { language, setLanguage } = usePreferences(); return <label className="preference-control"><span>{t('common.language')}</span><select value={language} onChange={(event) => setLanguage(event.target.value)}><option value="en">English</option><option value="ar">العربية</option></select></label>; }
