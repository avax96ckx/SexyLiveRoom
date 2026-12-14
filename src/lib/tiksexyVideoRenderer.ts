export type TikSexyRenderOptions = {
  trimStart: number;
  trimEnd: number;
  speed: number;
  filter: string;
  text: string;
  sticker: string;
  originalVolume: number;
  musicVolume: number;
  musicFile?: File | null;
  musicStart?: number;
  musicEnd?: number;
  fadeDuration?: number;
  onProgress?: (value: number) => void;
};

function pickRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const choices = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  return choices.find(type => MediaRecorder.isTypeSupported(type)) || '';
}

/**
 * Render the chosen source clip through canvas + MediaRecorder.
 * The canvas contains the baked visual edits; Web Audio mixes original and
 * custom audio into one synchronized output track.
 */
export async function renderTikSexyVideo(source: File, options: TikSexyRenderOptions): Promise<File> {
  if (typeof document === 'undefined' || !HTMLCanvasElement.prototype.captureStream ||
      typeof MediaRecorder === 'undefined' || !window.AudioContext && !(window as any).webkitAudioContext) {
    throw new Error('Kivinjari hiki hakiungi mkono export ya video iliyohaririwa. Tumia Chrome/Edge ya kisasa au jaribu kifaa kingine.');
  }
  const mimeType = pickRecorderMime();
  if (!mimeType) throw new Error('Kivinjari hiki hakina video format inayoweza kurekodiwa.');
  const video = document.createElement('video');
  video.src = URL.createObjectURL(source);
  video.playsInline = true;
  video.preload = 'auto';
  video.muted = false;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Imeshindikana kuanzisha video editor.');
  const music = options.musicFile ? new Audio(URL.createObjectURL(options.musicFile)) : null;
  if (music) { music.loop = false; music.preload = 'auto'; }
  let audioContext: AudioContext | null = null;
  let raf = 0;
  let recorder: MediaRecorder | null = null;
  let stopped = false;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Video haikuweza kusomwa.'));
    });
    const start = Math.max(0, Math.min(options.trimStart, Math.max(0, video.duration - 0.2)));
    const end = Math.max(start + 0.2, Math.min(options.trimEnd || video.duration, video.duration));
    if (!Number.isFinite(end) || end <= start) throw new Error('Weka mwanzo na mwisho sahihi wa video.');
    canvas.width = Math.min(video.videoWidth || 720, 1920);
    canvas.height = Math.max(1, Math.round(canvas.width * (video.videoHeight || 1280) / (video.videoWidth || 720)));
    const canvasStream = canvas.captureStream(30);
    const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
    audioContext = new AudioContextCtor();
    const destination = audioContext.createMediaStreamDestination();
    let musicGain: GainNode | null = null;
    const originalSource = audioContext.createMediaElementSource(video);
    const originalGain = audioContext.createGain();
    const originalBase = Math.max(0, Math.min(1, options.originalVolume / 100));
    originalGain.gain.value = originalBase;
    originalSource.connect(originalGain).connect(destination);
    if (music) {
      const musicSource = audioContext.createMediaElementSource(music);
      musicGain = audioContext.createGain();
      musicGain.gain.value = Math.max(0, Math.min(1, options.musicVolume / 100));
      musicSource.connect(musicGain).connect(destination);
    }
    const output = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...destination.stream.getAudioTracks(),
    ]);
    recorder = new MediaRecorder(output, { mimeType });
    const parts: BlobPart[] = [];
    const result = new Promise<File>((resolve, reject) => {
      recorder!.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
      recorder!.onerror = () => reject(new Error('Video export imeshindwa kurekodiwa.'));
      recorder!.onstop = () => {
        const blob = new Blob(parts, { type: recorder!.mimeType || mimeType });
        if (!blob.size) return reject(new Error('Video iliyohaririwa haina data.'));
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
        resolve(new File([blob], source.name.replace(/\.[^.]+$/, '') + '-tiksexy-edited.' + ext, { type: blob.type }));
      };
    });
    const draw = () => {
      if (stopped) return;
      ctx!.save();
      ctx!.filter = options.filter || 'none';
      ctx!.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx!.restore();
      if (options.text) {
        ctx!.save();
        ctx!.font = `bold ${Math.max(24, canvas.width * 0.055)}px system-ui`;
        ctx!.textAlign = 'center';
        ctx!.lineWidth = Math.max(3, canvas.width * 0.006);
        ctx!.strokeStyle = 'rgba(0,0,0,.8)';
        ctx!.fillStyle = '#fff';
        ctx!.strokeText(options.text, canvas.width / 2, canvas.height * 0.78, canvas.width * .88);
        ctx!.fillText(options.text, canvas.width / 2, canvas.height * 0.78, canvas.width * .88);
        ctx!.restore();
      }
      if (options.sticker) {
        ctx!.save();
        ctx!.font = `${Math.max(36, canvas.width * 0.12)}px system-ui`;
        ctx!.textAlign = 'center';
        ctx!.fillText(options.sticker, canvas.width * .82, canvas.height * .2);
        ctx!.restore();
      }
      const elapsed = Math.max(0, video.currentTime - start);
      const fade = Math.max(0, Math.min(options.fadeDuration ?? 0.35, (end-start)/2));
      const fadeIn = fade > 0 ? Math.min(1, elapsed/fade) : 1;
      const fadeOut = fade > 0 ? Math.min(1, Math.max(0,(end-video.currentTime)/fade)) : 1;
      const fadeLevel = Math.min(fadeIn,fadeOut);
      ctx!.save();ctx!.globalAlpha=1-fadeLevel;ctx!.fillStyle='#000';ctx!.fillRect(0,0,canvas.width,canvas.height);ctx!.restore();
      originalGain.gain.setValueAtTime(originalBase*fadeLevel,audioContext!.currentTime);
      if (musicGain) musicGain.gain.setValueAtTime(Math.max(0,Math.min(1,options.musicVolume/100))*fadeLevel,audioContext!.currentTime);
      if (music && music.currentTime >= (options.musicEnd || music.duration)) music.pause();
      options.onProgress?.(Math.min(99, Math.round(elapsed / (end - start) * 100)));
      if (video.currentTime >= end || video.ended) {
        stopped = true;
        cancelAnimationFrame(raf);
        video.pause();
        music?.pause();
        if (recorder?.state === 'recording') recorder.stop();
        return;
      }
      raf = requestAnimationFrame(draw);
    };
    await new Promise<void>((resolve, reject) => {
      const onSeeked = () => { video.removeEventListener('seeked', onSeeked); resolve(); };
      video.addEventListener('seeked', onSeeked, { once: true });
      video.currentTime = start;
      if (Math.abs(video.currentTime - start) < 0.01 && video.readyState >= 2) {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      }
      window.setTimeout(() => {
        if (video.readyState >= 2 && Math.abs(video.currentTime - start) < 0.15) resolve();
      }, 1200);
    });
    video.playbackRate = Math.max(.25, Math.min(2, options.speed));
    await audioContext.resume();
    recorder.start(250);
    await video.play();
    if (music) { await new Promise<void>((resolve,reject)=>{if(music!.readyState>=1)return resolve();music!.addEventListener('loadedmetadata',()=>resolve(),{once:true});music!.addEventListener('error',()=>reject(new Error('Faili ya muziki haiwezi kusomwa.')), {once:true});});const ms=Math.max(0,Math.min(options.musicStart||0,Math.max(0,music.duration-.05)));music.currentTime=ms;await music.play();}
    draw();
    const outputFile = await result;
    options.onProgress?.(100);
    return outputFile;
  } catch (error) {
    stopped = true;
    cancelAnimationFrame(raf);
    if (recorder?.state === 'recording') recorder.stop();
    throw error;
  } finally {
    video.pause();
    music?.pause();
    audioContext?.close().catch(() => {});
    URL.revokeObjectURL(video.src);
    if (music?.src) URL.revokeObjectURL(music.src);
  }
}
