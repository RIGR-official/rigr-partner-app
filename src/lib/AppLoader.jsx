import { Component, createContext, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import RigrAppLoader from '../components/RigrAppLoader.jsx';
import { createAppLoaderStore } from './appLoaderStore.js';
const idle = { start() {}, begin: () => () => {}, fail() {} };
const LoaderContext = createContext(idle);
export const useAppLoader = () => useContext(LoaderContext);
// Register only critical initial work. It is a no-op during ordinary navigation.
export function useInitialPageLoading(pending) {
  const loader = useAppLoader();
  useLayoutEffect(() => pending ? loader.begin() : undefined, [loader, pending]);
}
export function InitialRoutePending() { useInitialPageLoading(true); return null; }
class LaunchBoundary extends Component {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  componentDidCatch() { this.props.loader.fail(); }
  render() { return this.state.error ? <main role="alert"><h1>Could not open this page</h1><button onClick={() => window.location.reload()}>Reload</button></main> : this.props.children; }
}
export function LoaderProvider({ children, store, disabled = false }) {
  const [loader] = useState(() => store || createAppLoaderStore());
  const phase = useSyncExternalStore(loader.subscribe, loader.getSnapshot, () => 'loading');
  const visible = !disabled && phase !== 'idle', overlay = useRef(null), previousFocus = useRef(null);
  useLayoutEffect(() => {
    clearTimeout(window.__rigrBootTimer);
    delete window.__rigrBootTimer;
    return loader.mount();
  }, [loader]);
  useLayoutEffect(() => {
    if (!visible) return;
    previousFocus.current = document.activeElement;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    overlay.current?.querySelector('section')?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = oldOverflow;
      if (previousFocus.current?.isConnected) previousFocus.current.focus?.({ preventScroll: true });
    };
  }, [visible]);
  return <LoaderContext.Provider value={disabled ? idle : loader}>
    <div className="rigr-app-content" inert={visible} aria-busy={visible && phase === 'loading'}><LaunchBoundary loader={loader}>{children}</LaunchBoundary></div>
    {visible && <div ref={overlay}><RigrAppLoader phase={phase} /></div>}
  </LoaderContext.Provider>;
}
