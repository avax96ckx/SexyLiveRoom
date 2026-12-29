import { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    StripchatPlayer?: new (options: Record<string, unknown>) => {
      mount: (element: HTMLElement) => Promise<any>;
    };
  }
}

const PLAYER_SCRIPT = 'https://creative.septaent.com/widgets/Player/lib.js';
const PLAYER_BASE = 'https://creative.septaent.com/widgets/Player';
const AFFILIATE_USER_ID = '24f02826f75cd22ddfc38c695feaee17558f56730b9fad5eaaca35d392d60df0';

type Props = {
  modelName: string;
  className?: string;
};

let playerScriptPromise: Promise<void> | null = null;

function loadPlayerScript(): Promise<void> {
  if (window.StripchatPlayer) return Promise.resolve();
  if (playerScriptPromise) return playerScriptPromise;

  playerScriptPromise = new Promise<void>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>('script[data-stripchat-player="true"]');
    const shouldAppend = !script;
    if (!script) {
      script = document.createElement('script');
      script.src = PLAYER_SCRIPT;
      script.async = true;
      script.dataset.stripchatPlayer = 'true';
    }

    const cleanup = () => {
      script?.removeEventListener('load', onLoad);
      script?.removeEventListener('error', onError);
      window.clearTimeout(timeout);
    };
    const onLoad = () => {
      cleanup();
      if (window.StripchatPlayer) resolve();
      else reject(new Error('Stripchat Player script imefunguka lakini library haijasajiliwa.'));
    };
    const onError = () => {
      cleanup();
      reject(new Error('Imeshindikana kupakia Stripchat Player library.'));
    };
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('Stripchat Player imechukua muda mrefu kupakia.'));
    }, 15000);

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    // Covers the case where another component loaded the library first.
    if (window.StripchatPlayer) {
      cleanup();
      resolve();
    } else if (shouldAppend) {
      document.head.appendChild(script);
    }
  }).catch(error => {
    playerScriptPromise = null;
    throw error;
  });

  return playerScriptPromise;
}

function buildIframeUrl(modelName: string) {
  const url = new URL(PLAYER_BASE);
  url.searchParams.set('modelName', modelName);
  url.searchParams.set('userId', AFFILIATE_USER_ID);
  url.searchParams.set('strict', '1');
  url.searchParams.set('autoplay', 'playButton');
  return url.toString();
}

export default function StripchatPlayer({ modelName, className = '' }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [iframeFallback, setIframeFallback] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let mountedApp: any = null;
    let fallbackTimer = 0;

    const useFallback = (message: string) => {
      if (cancelled) return;
      setError(message);
      setIframeFallback(true);
      setLoading(false);
      try { mountedApp?.destroy?.(); } catch {}
    };

    async function mountPlayer() {
      setLoading(true);
      setError('');
      setIframeFallback(false);
      if (!modelName || !mountRef.current) {
        setLoading(false);
        setError('Username ya model haipo.');
        return;
      }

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
          try { mountedApp?.destroy?.(); } catch {}
          return;
        }

        const onError = (event: any) => {
          if (event?.fatal) useFallback(event?.type || 'JS Player imeshindwa kuonyesha stream.');
          else if (!cancelled) setError(event?.type || 'Player imeripoti hitilafu.');
        };
        const onReady = () => {
          if (!cancelled) {
            setLoading(false);
            setError('');
          }
        };
        mountedApp?.on?.('error', onError);
        mountedApp?.on?.('ready', onReady);

        // Some widget builds do not emit "ready"; keep the mounted player visible.
        window.setTimeout(() => {
          if (!cancelled) setLoading(false);
        }, 3500);

        // If JS Mode returns without rendering anything, switch to the official
        // documented iframe player rather than leaving an empty black panel.
        fallbackTimer = window.setTimeout(() => {
          const root = mountRef.current;
          if (!cancelled && root && root.childElementCount === 0) {
            useFallback('JS Mode haikuonyesha player. Tunatumia official player fallback.');
          }
        }, 9000) as unknown as number;
      } catch (cause) {
        useFallback(cause instanceof Error ? cause.message : 'Player haikuweza kuanzishwa.');
      }
    }

    void mountPlayer();
    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
      try { mountedApp?.destroy?.(); } catch {}
      if (mountRef.current) mountRef.current.innerHTML = '';
    };
  }, [modelName]);

  return (
    <div className={`relative w-full overflow-hidden rounded-2xl bg-black ${className}`}>
      <div
        ref={mountRef}
        className={`w-full aspect-video min-h-[260px] ${iframeFallback ? 'hidden' : ''}`}
      />
      {iframeFallback && (
        <iframe
          key={modelName}
          src={buildIframeUrl(modelName)}
          title={`Stripchat live player - ${modelName}`}
          className="block w-full aspect-video min-h-[260px] border-0 bg-black"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      )}
      {loading && !iframeFallback && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-sm text-white">
          Inapakia Stripchat Player...
        </div>
      )}
      {error && iframeFallback && (
        <p className="absolute bottom-2 left-2 right-2 rounded-lg bg-black/70 px-2 py-1 text-center text-[10px] text-gray-300">
          {error}
        </p>
      )}
      {!error && iframeFallback && (
        <p className="absolute bottom-2 left-2 right-2 text-center text-[10px] text-gray-400">
          Official Stripchat Player
        </p>
      )}
    </div>
  );
}
