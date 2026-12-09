import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { SavedItem } from '@/types';
import { ArrowLeft, Play, Trash2, BookMarked } from 'lucide-react';
import { toast } from 'sonner';

function getTypeIcon(type?: string) {
  if (!type) return '📌';
  if (type === 'video') return '🎬';
  if (type === 'live') return '🔴';
  if (type === 'malaya') return '💋';
  if (type.includes('room')) return '💋';
  if (type.includes('chat')) return '💬';
  if (type.includes('image')) return '🖼️';
  if (type === 'audio') return '🎵';
  return '📌';
}

function getTypeLabel(type?: string) {
  const map: Record<string, string> = {
    video: '🎬 Video',
    live: '🔴 Live',
    malaya: '💋 Malaya',
    room_video: '💋 SexyRoom Video',
    room_image: '💋 SexyRoom Picha',
    chat_video: '💬 Chat Video',
    chat_image: '💬 Chat Picha',
    audio: '🎵 Sauti',
    text: '💬 Ujumbe',
  };
  return map[type || ''] || type || 'Saved';
}

export default function Saved() {
  const navigate = useNavigate();
  const { user } = useAuth() as any;
  const [items, setItems] = useState<SavedItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) { navigate('/login'); return; }
    fetchSaved();
  }, [user]);

  async function fetchSaved() {
    if (!user) return;
    const { data } = await supabase
      .from('saved_items')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    setItems((data || []) as SavedItem[]);
    setLoading(false);
  }

  async function deleteSaved(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!user) return;
    const { error } = await supabase.from('saved_items').delete().eq('id', id).eq('user_id', user.id);
    if (error) {
      toast.error('Imeshindwa kuondoa kipengee. Jaribu tena.');
      return;
    }
    setItems(prev => prev.filter(i => i.id !== id));
    toast.success('Imeondolewa!');
  }

  async function handleOpen(item: SavedItem) {
    const type = item.content_type || '';
    const id = item.content_id;
    const url = item.content_url;
    const encodedId = id ? encodeURIComponent(id) : '';

    // Live options are stored separately from content_posts.
    if (type === 'live_option') {
      navigate(id ? `/live?opt=${encodedId}` : '/live');
      return;
    }

    // Reopen each saved item in the section where it originally lives.
    if (type === 'malaya') {
      navigate(id ? `/malaya?post=${encodedId}` : '/malaya');
      return;
    }
    if (type === 'services' || type === 'service') {
      navigate(id ? `/services?service=${encodedId}` : '/services');
      return;
    }
    if (type === 'live') {
      navigate(id ? `/live?opt=${encodedId}` : '/live');
      return;
    }

    // "video" is used by both the main Video section and TikSexy.
    // Read its source so saved items return to the section where they were posted.
    if (type === 'video' && id) {
      const { data: post, error } = await supabase
        .from('content_posts')
        .select('id,type,source,section')
        .eq('id', id)
        .maybeSingle();

      if (!error && post?.source === 'home') {
        navigate(`/video?post=${encodedId}`);
      } else {
        navigate(`/tiksexy?post=${encodedId}`);
      }
      return;
    }

    // SexyRoom messages open the room with the exact message selected.
    if (type === 'room_video' || type === 'room_image' || type === 'audio') {
      navigate(`/sexyroom${id ? `?msg=${encodedId}` : ''}`);
      return;
    }

    if (type === 'text' && id) {
      const senderMatch = item.content_url?.match(/^sender:([^|]+)/);
      const partnerId = senderMatch ? senderMatch[1] : null;
      if (partnerId) {
        navigate(`/chat/${encodeURIComponent(partnerId)}?msg=${encodedId}`);
      } else {
        navigate(`/sexyroom?msg=${encodedId}`);
      }
      return;
    }

    // Messenger media and messages should reopen the original conversation.
    if (type === 'chat_video' || type === 'chat_image' || type === 'chat_message') {
      if (!id) { navigate('/chat'); return; }
      const senderMatch = item.content_url?.match(/^sender:([^|]+)/);
      if (senderMatch?.[1]) {
        navigate(`/chat/${encodeURIComponent(senderMatch[1])}?msg=${encodedId}`);
        return;
      }
      const { data: msg } = await supabase
        .from('messages')
        .select('sender_id,receiver_id')
        .eq('id', id)
        .maybeSingle();
      if (msg) {
        const otherId = msg.sender_id === item.user_id ? msg.receiver_id : msg.sender_id;
        navigate(`/chat/${encodeURIComponent(otherId)}?msg=${encodedId}`);
      } else {
        navigate('/chat');
      }
      return;
    }

    // Older saved items may contain a direct media URL instead of a post ID.
    if (url && /\\.(mp4|webm|mov|avi|mkv)(?:[?#]|$)/i.test(url)) {
      navigate('/play', { state: { url, title: item.content_name || 'Video', urls: [url] } });
      return;
    }
    if (url) {
      navigate('/play', { state: { url, title: item.content_name || 'Media', urls: [url] } });
    }
  }

  return (
    <div className="page-container">
      <div className="top-bar px-4 py-3 flex items-center gap-3 sticky top-0 z-40">
        <button onClick={() => navigate(-1)} className="text-gray-400"><ArrowLeft className="w-6 h-6" /></button>
        <h1 className="text-white font-bold text-xl flex-1">🔖 Zilizohifadhiwa</h1>
        <span className="text-gray-500 text-sm">{items.length}</span>
      </div>

      <div className="max-w-md mx-auto px-4 pt-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-16">
            <BookMarked className="w-16 h-16 mx-auto mb-4 opacity-20 text-primary" />
            <p className="text-gray-400 text-lg">Bado hujahifadhi chochote</p>
            <p className="text-gray-600 text-sm mt-2">Bonyeza 🔖 kwenye ujumbe wowote kuhifadhi</p>
          </div>
        ) : (
          <div className="space-y-2">
            {items.map(item => (
              <div key={item.id}
                className="content-box flex items-center gap-3 p-3 cursor-pointer active:scale-[0.98] transition-transform"
                onClick={() => handleOpen(item)}>
                {/* Thumbnail */}
                <div className="relative w-14 h-14 rounded-xl overflow-hidden flex-shrink-0 bg-[#1a0a1a] flex items-center justify-center">
                  {item.thumbnail_url ? (
                    <>
                      <img src={item.thumbnail_url} alt="" className="w-full h-full object-cover" />
                      {(item.content_type === 'video' || item.content_type?.includes('video')) && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                          <Play className="w-5 h-5 text-white fill-white" />
                        </div>
                      )}
                    </>
                  ) : (
                    <span className="text-2xl">{getTypeIcon(item.content_type)}</span>
                  )}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <p className="text-white font-semibold text-sm truncate">
                    {item.content_name || 'Kitu kilichohifadhiwa'}
                  </p>
                  <p className="text-gray-400 text-xs mt-0.5">{getTypeLabel(item.content_type)}</p>
                  <p className="text-primary text-xs font-semibold mt-0.5">
                    Bonyeza kufungua →
                  </p>
                </div>

                {/* Date + delete */}
                <div className="flex flex-col items-end gap-2 flex-shrink-0">
                  <p className="text-gray-600 text-[10px]">
                    {new Date(item.created_at).toLocaleDateString('sw-TZ', { day: 'numeric', month: 'short' })}
                  </p>
                  <button onClick={e => deleteSaved(item.id, e)}
                    className="text-gray-600 hover:text-red-400 p-1">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="h-8" />
      </div>
    </div>
  );
}
