import { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    StripchatPlayer?: new (options: Record<string, unknown>) => {
      mount: (element: HTMLElement) => Promise<any>;
    };
  }
}

const PLAYER_SCRIPT = 'https://creative.septaent.com/widgets/Player/lib.js';
const AFFILIATE_USER_ID = '24f02826f75cd22ddfc38c695feaee17558f56730b9fad5eaaca35d392d60df0';

type Props = {
  modelName: string;
  className?: string;
};

let playerScriptPromise: Promise<void> | null = null;

function loadPlayerScript() {
  if (window.StripchatPlayer) return Promise.resolve();
  if (playerScriptPromise) return playerScriptPromise;

  playerScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-stripchat-player="true"]');
    const script = existing || document.createElement('script');
    const onLoad = () => window.StripchatPlayer ? resolve() : reject(new Error('Stripchat Player library haikupatikana.'));
    const onError = () => reject(new Error('Imeshindikana kupakia Stripchat Player library.'));
    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    if (!existing) {
      script.src = PLAYER_SCRIPT;
      script.async = true;
      script.dataset.stripchatPlayer = 'true';
      document.head.appendChild(script);
    } else if (window.StripchatPlayer) {
      resolve();
    }
  }).catch((error) => {
    playerScriptPromise = null;
    throw error;
  });
  return playerScriptPromise;
}

export default function StripchatPlayer({ modelName, className = '' }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let mountedApp: any = null;

    async function mountPlayer() {
      setLoading(true);
      setError('');
      if (!modelName || !mountRef.current) return;
      try {
        await loadPlayerScript();
        if (cancelled || !mountRef.current || !window.StripchatPlayer) return;
        const player = new window.StripchatPlayer({
          modelName,
          userId: AFFILIATE_USER_ID,
          strict: 1,
          autoplay: 'playButton',
        });
        mountedApp = await player.mount(mountRef.current);
        if (cancelled) {
          mountedApp?.destroy?.();
          return;
        }
        appRef.current = mountedApp;
        const onError = (event: any) => {
          if (!cancelled) setError(event?.type || 'Hitilafu imetokea kwenye player.');
        };
        const onReady = () => {
          if (!cancelled) setLoading(false);
        };
        mountedApp?.on?.('error', onError);
        mountedApp?.on?.('ready', onReady);
        (mountedApp as any).__stripchatHandlers = { onError, onReady };
        // Some library versions do not emit ready; keep the player usable.
        window.setTimeout(() => { if (!cancelled) setLoading(false); }, 2500);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Player haikuweza kuanzishwa.');
          setLoading(false);
        }
      }
    }

    void mountPlayer();
    return () => {
      cancelled = true;
      try {
        const handlers = (mountedApp as any)?.__stripchatHandlers;
        if (handlers?.onError) mountedApp?.off?.('error', handlers.onError);
        if (handlers?.onReady) mountedApp?.off?.('ready', handlers.onReady);
        mountedApp?.destroy?.();
      } catch {}
      if (appRef.current === mountedApp) appRef.current = null;
      if (mountRef.current) mountRef.current.innerHTML = '';
    };
  }, [modelName]);

  return (
    <div className={`relative w-full overflow-hidden rounded-2xl bg-black ${className}`}>
      <div ref={mountRef} className="w-full min-h-[260px] aspect-video" />
      {loading && !error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-sm text-white">
          Inapakia Stripchat Player...
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#160b18] p-4 text-center">
          <p className="text-sm font-semibold text-white">Player haijaanza</p>
          <p className="text-xs text-gray-300">{error}</p>
        </div>
      )}
    </div>
  );
}
