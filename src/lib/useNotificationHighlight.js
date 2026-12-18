import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export const NOTIFICATION_HIGHLIGHT_MS = 5000;

export function useNotificationHighlight(targetOverride) {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeId, setActiveId] = useState(null);
  const params = new URLSearchParams(location.search);
  const target = targetOverride === undefined ? params.get('notification_ref') : targetOverride;
  const key = params.get('notification') || params.get('notification_ref');
  useEffect(() => {
    setActiveId(null);
    if (!key || !target || !/^[a-z0-9-]+$/i.test(target)) return undefined;
    let timer;
    let element;
    const observer = new MutationObserver(findTarget);
    function findTarget() {
      if (element) return;
      element = document.querySelector(`[data-notification-ref="${target}"]`);
      if (!element) return;
      observer.disconnect();
      element.classList.add('notification-highlight');
      setActiveId(target);
      element.scrollIntoView({ behavior: 'instant', block: 'center' });
      timer = window.setTimeout(() => {
        element.classList.remove('notification-highlight');
        setActiveId(null);
        const clean = new URLSearchParams(location.search);
        ['notification', 'notification_ref', 'notification_message', 'notification_kind'].forEach((name) => clean.delete(name));
        navigate({ pathname: location.pathname, search: clean.toString(), hash: location.hash }, { replace: true });
      }, NOTIFICATION_HIGHLIGHT_MS);
    }
    observer.observe(document.body, { childList: true, subtree: true });
    findTarget();
    return () => { observer.disconnect(); window.clearTimeout(timer); element?.classList.remove('notification-highlight'); };
  }, [target, key, location.key, location.pathname, location.search, location.hash, navigate]);
  return activeId;
}
