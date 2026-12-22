import { useState } from 'react';
import { useAuth } from './authContext.js';
import { db } from './db.js';
import { getLang, loadInterfaceTranslations, setLang } from './i18n.js';

// Keep the header shortcut and the profile preference in sync.
export function useProfileLanguage(setToast) {
  const { profile, refresh } = useAuth();
  const [savingLanguage, setSavingLanguage] = useState(false);
  const changeLanguage = async (language) => {
    if (savingLanguage || language === getLang()) return;
    setSavingLanguage(true);
    try {
      const [saved] = await db.from('profiles').update({ lang: language }, { eq: { id: profile.id } });
      if (saved?.lang !== language) throw new Error('Language preference was not saved.');
      setLang(saved.lang);
      if (saved.lang === 'hi') void loadInterfaceTranslations();
      await refresh();
    } catch {
      setToast('Could not save your language preference. Please try again.');
    } finally { setSavingLanguage(false); }
  };
  return { savingLanguage, changeLanguage };
}
