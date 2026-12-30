import React, { createContext, useContext, useState, useCallback, lazy, Suspense } from 'react';

// ─── Types ──────────────────────────────────────────────────────────────────
export interface MediaItem {
  url: string;
  type: 'image' | 'video';
  title?: string;
}

interface MediaViewerContextType {
  openMedia: (items: MediaItem | MediaItem[], startIndex?: number) => void;
  openImage: (url: string, title?: string) => void;
  openVideo: (url: string, title?: string, urls?: string[]) => void;
  closeMedia: () => void;
}

const MediaViewerContext = createContext<MediaViewerContextType | null>(null);

export function useMediaViewer() {
  const ctx = useContext(MediaViewerContext);
  if (!ctx) throw new Error('useMediaViewer must be used within MediaViewerProvider');
  return ctx;
}

const GalleryViewer = lazy(() => import('./GlobalMediaViewerOverlay'));

// ─── Provider ────────────────────────────────────────────────────────────────
export function MediaViewerProvider({ children }: { children: React.ReactNode }) {
  const [mediaState, setMediaState] = useState<{ items: MediaItem[]; index: number } | null>(null);

  const openMedia = useCallback((items: MediaItem | MediaItem[], startIndex = 0) => {
    const arr = Array.isArray(items) ? items : [items];
    setMediaState({ items: arr, index: startIndex });
  }, []);

  const openImage = useCallback((url: string, title?: string) => {
    setMediaState({ items: [{ url, type: 'image', title }], index: 0 });
  }, []);

  const openVideo = useCallback((url: string, title?: string, urls?: string[]) => {
    if (urls && urls.length > 1) {
      const items: MediaItem[] = urls.map(u => ({
        url: u,
        type: /\.(mp4|webm|mov|avi|mkv)/i.test(u) ? 'video' : 'image',
        title,
      }));
      setMediaState({ items, index: 0 });
    } else {
      setMediaState({ items: [{ url, type: 'video', title }], index: 0 });
    }
  }, []);

  const closeMedia = useCallback(() => setMediaState(null), []);

  return (
    <MediaViewerContext.Provider value={{ openMedia, openImage, openVideo, closeMedia }}>
      {children}
      {mediaState && (
        <Suspense fallback={
          <div
            className="fixed inset-0 z-[500] flex flex-col items-center justify-center bg-black"
            role="status"
            aria-live="polite"
            aria-label="Inafungua media"
          >
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-pink-500/30 border-t-pink-500" />
            <p className="mt-4 text-sm font-semibold text-white">Inafungua media...</p>
          </div>
        }>
          <GalleryViewer
            items={mediaState.items}
            startIndex={mediaState.index}
            onClose={closeMedia}
          />
        </Suspense>
      )}
    </MediaViewerContext.Provider>
  );
}
