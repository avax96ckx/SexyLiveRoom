import { useEffect, useId, useState } from 'react';
import { useApp } from '@/contexts/AppContext';

type AdPlacement = 'home' | 'video' | 'live' | 'malaya' | 'tiksexy';
declare global { interface Window { adsbygoogle?: any[] } }

export default function AdSlot({ placement, className = '' }: { placement: AdPlacement; className?: string }) {
  const { settings } = useApp();
  const reactId = useId();
  const client = (settings.adsense_client || '').trim();
  const slot = (settings[`adsense_slot_${placement}`] || '').trim();
  const enabled = settings.ads_enabled === 'true';
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled || !client || !slot || !/^ca-pub-\d+$/.test(client)) { setReady(false); return; }
    setReady(false);
    const scriptId = 'google-adsense-script';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (script && script.dataset.publisherClient !== client) {
      script.remove();
      script = null;
    }
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.dataset.publisherClient = client;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
      document.head.appendChild(script);
    }
    const elementId = `adsense-${placement}-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const timer = window.setTimeout(() => {
      const element = document.getElementById(elementId);
      if (!element) return;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
        setReady(true);
      } catch (error) {
        console.warn('AdSense slot could not initialize:', error);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [enabled, client, slot, placement, reactId]);

  if (!enabled || !client || !slot || !/^ca-pub-\d+$/.test(client)) return null;

  return (
    <aside className={`mx-auto my-3 w-full max-w-5xl px-3 ${className}`} aria-label="Advertisement">
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/20 p-2">
        <p className="mb-1 text-center text-[9px] uppercase tracking-[0.2em] text-gray-500">Advertisement</p>
        <ins id={`adsense-${placement}-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`}
          className="adsbygoogle block min-h-[90px] w-full"
          style={{ display: 'block' }}
          data-ad-client={client}
          data-ad-slot={slot}
          data-ad-format="auto"
          data-full-width-responsive="true" />
        {!ready && <span className="sr-only">Ad loading</span>}
      </div>
    </aside>
  );
}
