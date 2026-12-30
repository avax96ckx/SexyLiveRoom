import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase, normalizePhone, phoneToEmail, getAllPhoneEmails, deviceManagementRpc } from '@/lib/supabase';
import { toast } from 'sonner';
import { getDeviceInfo } from '@/lib/deviceManager';
import { Eye, EyeOff, Phone, Lock, User, Loader2, ArrowLeft, Mail, Camera, QrCode, X } from 'lucide-react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';

export default function Login() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { login: authLogin, user } = useAuth() as any;
  const qrLoginStarted = useRef(false);
  const qrVideoRef = useRef<HTMLVideoElement | null>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrScanFrame = useRef<number | null>(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [qrScannerError, setQrScannerError] = useState('');
  const [qrLoginStatus, setQrLoginStatus] = useState('');
  const [desktopQrImage, setDesktopQrImage] = useState('');
  const [desktopQrSeconds, setDesktopQrSeconds] = useState(0);
  const [desktopQrLoading, setDesktopQrLoading] = useState(false);
  const desktopQrPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const desktopQrTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const desktopQrProcessing = useRef(false);

  const [mode, setMode] = useState<'login' | 'signup'>(
    params.get('mode') === 'signup' || params.get('bonus') === '1' ? 'signup' : 'login'
  );
  const showBonus = params.get('bonus') === '1';
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showEmailAuth, setShowEmailAuth] = useState(false);
  const [emailMode, setEmailMode] = useState<'login' | 'signup'>('login');
  const [emailAddress, setEmailAddress] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailName, setEmailName] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);

  useEffect(() => {
    if (user) navigate('/');
  }, [user, navigate]);

  useEffect(() => {
    if (!qrScannerOpen) return;
    let active = true;
    let stream: MediaStream | null = null;
    let scanned = false;
    const stopScanner = () => {
      active = false;
      if (qrScanFrame.current !== null) cancelAnimationFrame(qrScanFrame.current);
      qrScanFrame.current = null;
      stream?.getTracks().forEach(track => track.stop());
      if (qrVideoRef.current) qrVideoRef.current.srcObject = null;
    };
    const scan = () => {
      if (!active || scanned) return;
      const video = qrVideoRef.current;
      const canvas = qrCanvasRef.current;
      if (video && canvas && video.readyState === HTMLMediaElement.HAVE_ENOUGH_DATA) {
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (context) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const frame = context.getImageData(0, 0, canvas.width, canvas.height);
          const result = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'attemptBoth' });
          if (result?.data) {
            try {
              let payload = result.data;
              if (/^https?:\/\//i.test(payload)) {
                const scannedUrl = new URL(payload);
                payload = scannedUrl.searchParams.get('deviceQR') || '';
              }
              if (!payload) throw new Error('QR hii si ya kuingia kwenye kifaa.');
              const isSessionToken = /^[a-f0-9]{64}$/i.test(payload);
              if (!isSessionToken) {
                const decoded = JSON.parse(atob(payload));
                if (typeof decoded?.userId !== 'string' || !/^[a-f0-9]{64}$/i.test(decoded?.authToken || '') || Number(decoded?.exp) <= Date.now()) {
                  throw new Error('QR imekwisha muda au si sahihi. Tengeneza QR mpya kwenye kifaa kingine.');
                }
              }
              scanned = true;
              stopScanner();
              setQrScannerOpen(false);
              setQrScannerError('');
              setQrLoginStatus('QR imesomwa. Inathibitisha akaunti, subiri...');
              void handleDeviceQRLogin(payload);
              return;
            } catch (error: any) {
              setQrScannerError(error?.message || 'QR code si sahihi.');
            }
          }
        }
      }
      if (active) qrScanFrame.current = requestAnimationFrame(scan);
    };
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kivinjari hiki hakiruhusu kamera. Fungua tovuti kwa HTTPS.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (!active) { stream.getTracks().forEach(track => track.stop()); return; }
        if (qrVideoRef.current) {
          qrVideoRef.current.srcObject = stream;
          await qrVideoRef.current.play();
          scan();
        }
      } catch (error: any) {
        setQrScannerError(error?.name === 'NotAllowedError' ? 'Ruhusu matumizi ya kamera kwenye kivinjari kisha jaribu tena.' : (error?.message || 'Imeshindikana kuwasha kamera.'));
      }
    };
    void start();
    return stopScanner;
  }, [qrScannerOpen, navigate]);

  useEffect(() => {
    if (qrLoginStarted.current) return;
    const qrPayload = params.get('deviceQR');
    if (!qrPayload) return;
    qrLoginStarted.current = true;
    void handleDeviceQRLogin(qrPayload);
  }, [params]);

  async function handleDeviceQRLogin(qrPayload: string) {
    setLoading(true);
    setQrLoginStatus('Inathibitisha QR...');
    try {
      let authToken = qrPayload.trim();
      if (!/^[a-f0-9]{64}$/i.test(authToken)) {
        let decoded: any;
        try { decoded = JSON.parse(atob(qrPayload)); }
        catch { throw new Error('QR ya kifaa si sahihi. Tengeneza QR mpya.'); }
        authToken = typeof decoded?.authToken === 'string' ? decoded.authToken : '';
        if (!authToken || !/^[a-f0-9]{64}$/i.test(authToken) || Number(decoded?.exp) <= Date.now()) {
          throw new Error('QR ya kifaa imekwisha muda au si sahihi. Tengeneza mpya.');
        }
      }

      const { data: qrResult, error: qrError } = await supabase.functions.invoke('qr-login', {
        body: { token: authToken },
      });
      if (qrError || !qrResult?.success || !qrResult?.email || !qrResult?.email_otp) {
        throw new Error(qrResult?.error || qrError?.message || 'QR login haikukubaliwa. Tengeneza QR mpya.');
      }

      const { data: verified, error: verifyError } = await supabase.auth.verifyOtp({
        email: qrResult.email,
        token: qrResult.email_otp,
        type: 'magiclink',
      });
      if (verifyError || !verified?.user) {
        throw new Error('Imeshindwa kuthibitisha QR. Jaribu kutengeneza QR mpya.');
      }

      const { data: profile, error: profileError } = await supabase
        .from('user_profiles').select('*').eq('id', verified.user.id).maybeSingle();
      if (profileError || !profile) throw new Error('Wasifu wa akaunti haujapatikana.');
      if (profile.is_blocked || profile.account_status === 'blocked') {
        await supabase.auth.signOut({ scope: 'local' });
        throw new Error('Akaunti hii imezuiwa. Wasiliana na admin.');
      }

      const device = getDeviceInfo(verified.user.id);
      const { data: deviceAccess, error: deviceError } = await deviceManagementRpc('register_my_device', {
        p_device_id: device.deviceId,
        p_device_name: device.deviceName,
        p_browser: device.browser,
        p_os: device.os,
        p_device_type: device.deviceType,
      });
      if (deviceError || deviceAccess?.allowed === false) {
        await supabase.auth.signOut({ scope: 'local' });
        throw new Error('Kifaa hiki hakiruhusiwi kuingia kwenye akaunti hii.');
      }

      authLogin(verified.user, profile);
      setQrLoginStatus('QR imekubaliwa. Umeingia kikamilifu!');
      toast.success('QR imekubaliwa! Umeingia kwenye kifaa hiki.');
      navigate('/', { replace: true });
    } catch (error: any) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      const message = error?.message || 'QR login imeshindwa. Jaribu tena.';
      setQrLoginStatus('Imeshindikana: ' + message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }



  async function generateDesktopQr() {
    if (desktopQrLoading) return;
    setDesktopQrLoading(true);
    setDesktopQrImage('');
    setDesktopQrSeconds(0);
    setQrLoginStatus('Inatengeneza QR salama ya kuingia...');
    desktopQrProcessing.current = false;
    if (desktopQrPollRef.current) clearInterval(desktopQrPollRef.current);
    if (desktopQrTimerRef.current) clearInterval(desktopQrTimerRef.current);
    try {
      const { data, error } = await supabase.rpc('create_qr_login_session');
      const session = Array.isArray(data) ? data[0] : data;
      if (error || !session?.session_token || !session?.expires_at) {
        throw new Error(error?.message || 'Imeshindikana kutengeneza QR session.');
      }
      const token = String(session.session_token);
      const expiry = new Date(session.expires_at).getTime();
      const qrImage = await QRCode.toDataURL(token, {
        width: 280, margin: 2, errorCorrectionLevel: 'H',
        color: { dark: '#0a030f', light: '#ffffff' },
      });
      setDesktopQrImage(qrImage);
      setDesktopQrSeconds(Math.max(0, Math.floor((expiry - Date.now()) / 1000)));
      setQrLoginStatus('Scan QR hii kwa simu iliyoingia tayari kwenye akaunti yako.');
      desktopQrTimerRef.current = setInterval(() => {
        const remaining = Math.max(0, Math.floor((expiry - Date.now()) / 1000));
        setDesktopQrSeconds(remaining);
        if (remaining <= 0) {
          if (desktopQrTimerRef.current) clearInterval(desktopQrTimerRef.current);
          if (desktopQrPollRef.current) clearInterval(desktopQrPollRef.current);
          desktopQrTimerRef.current = null;
          desktopQrPollRef.current = null;
          setDesktopQrImage('');
          setQrLoginStatus('QR imeisha muda. Bonyeza Reload QR Code.');
        }
      }, 1000);
      desktopQrPollRef.current = setInterval(async () => {
        if (desktopQrProcessing.current) return;
        const { data: statusRows, error: statusError } = await supabase.rpc('get_qr_login_session', { p_session_token: token });
        if (statusError) {
          setQrLoginStatus('Inasubiri uthibitisho wa simu...');
          return;
        }
        const row = Array.isArray(statusRows) ? statusRows[0] : statusRows;
        if (row?.status === 'authenticated') {
          desktopQrProcessing.current = true;
          if (desktopQrPollRef.current) clearInterval(desktopQrPollRef.current);
          if (desktopQrTimerRef.current) clearInterval(desktopQrTimerRef.current);
          desktopQrPollRef.current = null;
          desktopQrTimerRef.current = null;
          setDesktopQrImage('');
          setQrLoginStatus('Simu imeidhinisha. Inaingia kwenye akaunti...');
          await handleDeviceQRLogin(token);
        } else if (row?.status === 'expired') {
          if (desktopQrPollRef.current) clearInterval(desktopQrPollRef.current);
          if (desktopQrTimerRef.current) clearInterval(desktopQrTimerRef.current);
          desktopQrPollRef.current = null;
          desktopQrTimerRef.current = null;
          setDesktopQrImage('');
          setDesktopQrSeconds(0);
          setQrLoginStatus('QR imeisha muda. Bonyeza Reload QR Code.');
        }
      }, 2000);
    } catch (error: any) {
      setQrLoginStatus('Imeshindikana: ' + (error?.message || 'QR haikutengenezwa.'));
      toast.error(error?.message || 'Imeshindikana kutengeneza QR.');
    } finally {
      setDesktopQrLoading(false);
    }
  }

  useEffect(() => () => {
    if (desktopQrPollRef.current) clearInterval(desktopQrPollRef.current);
    if (desktopQrTimerRef.current) clearInterval(desktopQrTimerRef.current);
  }, []);

  // ─── LOGIN ───────────────────────────────────────────────────────────────
  async function handleLogin() {
    const trimPhone = phone.trim();
    const trimPass = password.trim();
    if (!trimPhone) return toast.error('Weka namba ya simu');
    if (!trimPass) return toast.error('Weka password yako');
    if (trimPass.length < 6) return toast.error('Password lazima iwe herufi 6 au zaidi');
    setLoading(true);
    const emailVariants = getAllPhoneEmails(trimPhone);
    let successUser: any = null;
    for (const email of emailVariants) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password: trimPass });
      if (!error && data?.user) { successUser = data.user; break; }
    }
    if (!successUser) {
      toast.error('Namba au password si sahihi. Kama hujasajili bonyeza JISAJILI.');
      setLoading(false); return;
    }
    const prof = await getOrCreateProfile(successUser, trimPhone);
    if (prof?.is_blocked) {
      await supabase.auth.signOut({ scope: 'local' });
      toast.error('Akaunti yako imezuiwa. Wasiliana na admin.');
      setLoading(false); return;
    }
    const device = getDeviceInfo(successUser.id);
    const { data: deviceAccess, error: deviceError } = await deviceManagementRpc('register_my_device', {
      p_device_id: device.deviceId,
      p_device_name: device.deviceName,
      p_browser: device.browser,
      p_os: device.os,
      p_device_type: device.deviceType,
    });
    if (!deviceError && deviceAccess?.allowed === false) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      toast.error('Kifaa hiki kimezuiwa kwenye akaunti hii. Tumia kifaa kingine au fungua zuio.');
      setLoading(false);
      return;
    }
    authLogin(successUser, prof);
    toast.success('Karibu! Umeingia kwa mafanikio.');
    navigate('/');
  }

  // ─── SIGNUP ──────────────────────────────────────────────────────────────
  async function handleSignup() {
    const trimName = username.trim();
    const trimPhone = phone.trim();
    const trimPass = password.trim();
    if (!trimName) return toast.error('Weka jina lako');
    if (!trimPhone) return toast.error('Weka namba ya simu');
    if (!trimPass) return toast.error('Weka password');
    if (trimPass.length < 6) return toast.error('Password lazima iwe herufi 6 au zaidi');
    setLoading(true);
    const normalPhone = normalizePhone(trimPhone);
    const email = `${normalPhone}@slr.app`;
    const { data: signupData, error: signupError } = await supabase.auth.signUp({
      email, password: trimPass,
      options: { data: { username: trimName, phone: normalPhone }, emailRedirectTo: undefined }
    });
    if (signupError) {
      if (signupError.message.toLowerCase().includes('already registered') || signupError.message.toLowerCase().includes('user already')) {
        toast.info('Namba hii imeshasajiliwa. Inajaribu kuingia...');
        setMode('login'); setTimeout(() => handleLogin(), 100); return;
      }
      toast.error('Hitilafu ya usajili: ' + signupError.message);
      setLoading(false); return;
    }
    if (!signupData?.user) { toast.error('Hitilafu: Akaunti haijafunguliwa. Jaribu tena.'); setLoading(false); return; }
    const newUser = signupData.user;
    const refCode = Math.random().toString(36).substring(2, 10).toUpperCase();
    let referrerId: string | null = null;
    const refParam = params.get('ref') || refCode;
    if (refParam) {
      const { data: referrer } = await supabase.from('user_profiles').select('id, referral_count').eq('referral_code', refParam).single();
      if (referrer) {
        referrerId = referrer.id;
        await supabase.from('user_profiles').update({ referral_count: (referrer.referral_count || 0) + 1 }).eq('id', referrer.id);
        await supabase.from('referrals').insert({ referrer_id: referrer.id, referred_id: newUser.id });
      }
    }
    const { data: prof, error: profError } = await supabase.from('user_profiles').upsert({
      id: newUser.id, username: trimName, email, phone: normalPhone,
      referral_code: refCode, referred_by: referrerId, is_admin: false,
      balance: 0, referral_count: 0, phone_visible: false, is_vip: false, is_business: false, is_blocked: false, account_status: 'active',
    }).select().single();
    if (!profError && newUser) {
      const { data: loginData, error: loginErr } = await supabase.auth.signInWithPassword({ email, password: trimPass });
      if (!loginErr && loginData?.user) {
        authLogin(loginData.user, prof as any);
        toast.success(`🎉 Karibu ${trimName}! Akaunti imefunguliwa!`);
        navigate('/'); return;
      }
    }
    if (signupData.session) {
      authLogin(newUser, prof as any);
      toast.success(`🎉 Karibu ${trimName}! Akaunti imefunguliwa!`);
      navigate('/');
    } else {
      toast.success('Akaunti imefunguliwa! Sasa ingia na namba na password yako.');
      setMode('login');
    }
    setLoading(false);
  }

  // ─── GOOGLE LOGIN ─────────────────────────────────────────────────────────
  async function handleGoogleLogin() {
    // Always redirect back to the Vercel production URL to avoid onspace.ai redirect
    const prodUrl = 'https://sexy-live-room.vercel.app';
    const redirectTo = `${prodUrl}/`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: { access_type: 'offline', prompt: 'consent' },
        skipBrowserRedirect: false,
      }
    });
    if (error) toast.error('Google login imeshindwa: ' + error.message);
  }


  // ─── EMAIL ACCOUNT LOGIN / SIGNUP ────────────────────────────────────────
  async function handleEmailAuth() {
    const cleanEmail = emailAddress.trim().toLowerCase();
    const cleanPassword = emailPassword;
    if (!cleanEmail) return toast.error('Weka email yako');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return toast.error('Email si sahihi');
    if (cleanPassword.length < 6) return toast.error('Password lazima iwe herufi 6 au zaidi');
    if (emailMode === 'signup' && !emailName.trim()) return toast.error('Weka jina lako');
    setEmailLoading(true);
    try {
      if (emailMode === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password: cleanPassword });
        if (error || !data.user) {
          toast.error('Email au password si sahihi.');
          setEmailLoading(false);
          return;
        }
        let { data: profile } = await supabase.from('user_profiles').select('*').eq('id', data.user.id).maybeSingle();
        if (profile?.is_blocked || profile?.account_status === 'blocked') {
          await supabase.auth.signOut({ scope: 'local' });
          toast.error('Akaunti yako imezuiwa. Wasiliana na admin.');
          setEmailLoading(false);
          return;
        }
        if (!profile) {
          const meta = data.user.user_metadata || {};
          const { data: createdProfile, error: profileError } = await supabase.from('user_profiles').upsert({
            id: data.user.id,
            email: cleanEmail,
            username: meta.username || cleanEmail.split('@')[0],
            is_admin: false,
            balance: 0,
            referral_code: Math.random().toString(36).substring(2, 10).toUpperCase(),
            referral_count: 0,
            phone_visible: false,
            is_vip: false,
            is_business: false,
            is_blocked: false,
            account_status: 'active',
          }).select().single();
          if (profileError || !createdProfile) {
            toast.error('Umeingia lakini wasifu haukupatikana. Jaribu tena.');
            setEmailLoading(false);
            return;
          }
          profile = createdProfile;
        }
        authLogin(data.user, profile as any);
        toast.success('Karibu! Umeingia kwa mafanikio.');
        navigate('/');
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: cleanPassword,
          options: { data: { username: emailName.trim(), full_name: emailName.trim() } },
        });
        if (error) {
          toast.error('Usajili umeshindikana: ' + error.message);
          setEmailLoading(false);
          return;
        }
        if (data.session && data.user) {
          toast.success('Akaunti imefunguliwa! Karibu Sexy Live Room.');
          navigate('/');
        } else {
          toast.success('Akaunti imefunguliwa. Angalia email yako kuthibitisha akaunti, kisha ingia.');
          setEmailMode('login');
        }
      }
    } catch (err: any) {
      toast.error('Hitilafu: ' + (err?.message || 'Jaribu tena.'));
    }
    setEmailLoading(false);
  }

  async function getOrCreateProfile(authUser: any, rawPhone: string) {
    const { data: existing } = await supabase.from('user_profiles').select('*').eq('id', authUser.id).single();
    if (existing) return existing;
    const normalPhone = normalizePhone(rawPhone);
    const { data: newProf } = await supabase.from('user_profiles').upsert({
      id: authUser.id, username: `user_${normalPhone.slice(-4)}`,
      email: authUser.email || `${normalPhone}@slr.app`, phone: normalPhone,
      is_admin: false, balance: 0, referral_code: Math.random().toString(36).substring(2, 10).toUpperCase(),
      referral_count: 0, phone_visible: false, is_vip: false, is_business: false, is_blocked: false, account_status: 'active',
    }).select().single();
    return newProf;
  }

  const isLogin = mode === 'login';
  const isSignup = mode === 'signup';

  // Email login/signup is a separate full-screen page, not an inline panel.
  if (showEmailAuth) {
    return (
      <div className="min-h-screen flex flex-col" style={{ background: '#0a030f' }}>
        <div className="flex-1 flex flex-col justify-center px-6 py-8 max-w-md mx-auto w-full">
          <button type="button" onClick={() => setShowEmailAuth(false)}
            className="flex items-center gap-2 text-gray-300 mb-6 self-start">
            <ArrowLeft className="w-5 h-5" /> Rudi kwenye ukurasa wa kuingia
          </button>

          <div className="text-center mb-8">
            <div className="text-6xl mb-3">💋</div>
            <h2 className="text-white font-black text-2xl" style={{ textShadow: '0 0 30px #FF1493, 0 0 60px #FF1493' }}>
              SEXY LIVE ROOM
            </h2>
            <p className="text-gray-400 text-sm mt-2">
              {emailMode === 'login' ? 'Ingia kwa kutumia Google email' : 'Jisajili kwa kutumia Google email'}
            </p>
          </div>

          <div className="flex rounded-2xl p-1 mb-6" style={{ background: 'rgba(30,10,30,0.9)', border: '1px solid rgba(255,20,147,0.2)' }}>
            <button type="button" onClick={() => setEmailMode('login')}
              className="flex-1 py-2.5 rounded-xl font-bold text-sm"
              style={emailMode === 'login' ? { background: 'linear-gradient(135deg,#FF1493,#C2185B)', color: 'white' } : { color: '#9ca3af' }}>
              INGIA
            </button>
            <button type="button" onClick={() => setEmailMode('signup')}
              className="flex-1 py-2.5 rounded-xl font-bold text-sm"
              style={emailMode === 'signup' ? { background: 'linear-gradient(135deg,#FF1493,#C2185B)', color: 'white' } : { color: '#9ca3af' }}>
              JISAJILI
            </button>
          </div>

          <div className="space-y-4">
            {emailMode === 'signup' && (
              <div className="relative">
                <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
                <input type="text" placeholder="Jina lako kamili" value={emailName} onChange={e => setEmailName(e.target.value)}
                  className="w-full rounded-2xl pl-12 pr-4 py-3.5 text-white text-sm focus:outline-none"
                  style={{ background: 'rgba(26,8,26,0.9)', border: '1px solid rgba(255,20,147,0.25)' }} autoComplete="name" />
              </div>
            )}
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
              <input type="email" placeholder="Google email address" value={emailAddress} onChange={e => setEmailAddress(e.target.value)}
                className="w-full rounded-2xl pl-12 pr-4 py-3.5 text-white text-sm focus:outline-none"
                style={{ background: 'rgba(26,8,26,0.9)', border: '1px solid rgba(255,20,147,0.25)' }} autoComplete="email" />
            </div>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
              <input type="password" placeholder="Password (angalau herufi 6)" value={emailPassword}
                onChange={e => setEmailPassword(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleEmailAuth(); }}
                className="w-full rounded-2xl pl-12 pr-4 py-3.5 text-white text-sm focus:outline-none"
                style={{ background: 'rgba(26,8,26,0.9)', border: '1px solid rgba(255,20,147,0.25)' }}
                autoComplete={emailMode === 'login' ? 'current-password' : 'new-password'} />
            </div>
            <button type="button" onClick={handleEmailAuth} disabled={emailLoading}
              className="w-full py-4 rounded-2xl font-black text-white text-lg disabled:opacity-60"
              style={{ background: 'linear-gradient(135deg,#FF1493,#C2185B)', boxShadow: '0 8px 25px rgba(255,20,147,0.35)' }}>
              {emailLoading ? <span className="flex items-center justify-center gap-2"><Loader2 className="w-5 h-5 animate-spin" />Tafadhali subiri...</span>
                : emailMode === 'login' ? '🔐 INGIA' : '🎉 JISAJILI SASA'}
            </button>
          </div>

          <p className="text-center text-gray-500 text-sm mt-6">
            {emailMode === 'login' ? 'Bado huna akaunti? ' : 'Una akaunti tayari? '}
            <button type="button" onClick={() => setEmailMode(emailMode === 'login' ? 'signup' : 'login')}
              className="text-primary font-bold hover:underline">
              {emailMode === 'login' ? 'Jisajili bure' : 'Ingia'}
            </button>
          </p>

          <div className="mt-4 p-3 rounded-xl text-center" style={{ background: 'rgba(255,20,147,0.05)', border: '1px solid rgba(255,20,147,0.1)' }}>
            <p className="text-gray-500 text-xs">
              💡 Tatizo la kuingia? Wasiliana na msaada kupitia{' '}
              <button onClick={async () => {
                const { data } = await supabase.from('app_settings').select('value').eq('key', 'whatsapp_support').single();
                const num = ((data?.value) || '+255655299602').replace(/[^0-9]/g, '');
                window.open(`https://wa.me/${num}`, '_blank');
              }} className="text-green-400 underline">WhatsApp</button>
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#0a030f' }}>
      <div className="flex-1 flex flex-col justify-center px-6 py-8 max-w-md mx-auto w-full">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="text-6xl mb-3">💋</div>
          <h2 className="text-white font-black text-2xl" style={{ textShadow: '0 0 30px #FF1493, 0 0 60px #FF1493' }}>
            SEXY LIVE ROOM
          </h2>
          {showBonus ? (
            <div className="mt-2 px-4 py-2 rounded-xl" style={{ background: 'rgba(255,20,147,0.1)', border: '1px solid rgba(255,20,147,0.3)' }}>
              <p className="text-primary font-black text-lg">🎁 Jisajili Upate Bonus!</p>
              <p className="text-gray-400 text-xs">Rafiki yako amekualika - Jisajili sasa upate zawadi</p>
            </div>
          ) : (
            <p className="text-gray-500 text-sm mt-1">
              {isLogin ? 'Ingia kwenye akaunti yako' : 'Fungua akaunti mpya bure'}
            </p>
          )}
        </div>

        {/* Tab switcher */}
        <div className="flex rounded-2xl p-1 mb-6" style={{ background: 'rgba(30,10,30,0.9)', border: '1px solid rgba(255,20,147,0.2)' }}>
          <button onClick={() => setMode('login')}
            className="flex-1 py-2.5 rounded-xl font-bold text-sm transition-all"
            style={isLogin ? { background: 'linear-gradient(135deg,#FF1493,#C2185B)', color: 'white', boxShadow: '0 4px 15px rgba(255,20,147,0.4)' } : { color: '#9ca3af' }}>
            INGIA
          </button>
          <button onClick={() => setMode('signup')}
            className="flex-1 py-2.5 rounded-xl font-bold text-sm transition-all"
            style={isSignup ? { background: 'linear-gradient(135deg,#FF1493,#C2185B)', color: 'white', boxShadow: '0 4px 15px rgba(255,20,147,0.4)' } : { color: '#9ca3af' }}>
            JISAJILI
          </button>
        </div>

        {/* Form */}
        <div className="space-y-4">
          {isSignup && (
            <div className="relative">
              <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
              <input type="text" placeholder="Jina lako kamili" value={username} onChange={e => setUsername(e.target.value)}
                className="w-full rounded-2xl pl-12 pr-4 py-3.5 text-white text-sm focus:outline-none"
                style={{ background: 'rgba(26,8,26,0.9)', border: '1px solid rgba(255,20,147,0.25)' }} autoComplete="name" />
            </div>
          )}

          <div className="relative">
            <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
            <input type="tel" placeholder="Namba ya simu (mfano: 0655299602)" value={phone} onChange={e => setPhone(e.target.value)}
              className="w-full rounded-2xl pl-12 pr-4 py-3.5 text-white text-sm focus:outline-none"
              style={{ background: 'rgba(26,8,26,0.9)', border: '1px solid rgba(255,20,147,0.25)' }} inputMode="tel" autoComplete="tel" />
          </div>
          {phone.trim().length >= 9 && (
            <p className="text-gray-600 text-xs px-2 -mt-2">Akaunti: {phoneToEmail(phone.trim())}</p>
          )}

          <div className="relative">
            <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
            <input type={showPw ? 'text' : 'password'} placeholder="Password (herufi 6+)" value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { isLogin ? handleLogin() : handleSignup(); } }}
              className="w-full rounded-2xl pl-12 pr-12 py-3.5 text-white text-sm focus:outline-none"
              style={{ background: 'rgba(26,8,26,0.9)', border: '1px solid rgba(255,20,147,0.25)' }}
              autoComplete={isLogin ? 'current-password' : 'new-password'} />
            <button onClick={() => setShowPw(!showPw)} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300">
              {showPw ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </button>
          </div>

          <button onClick={isLogin ? handleLogin : handleSignup} disabled={loading}
            className="w-full py-4 rounded-2xl font-black text-white text-lg transition-all active:scale-95 disabled:opacity-60"
            style={{ background: loading ? 'rgba(255,20,147,0.5)' : 'linear-gradient(135deg,#FF1493,#C2185B)', boxShadow: loading ? 'none' : '0 8px 25px rgba(255,20,147,0.4)' }}>
            {loading ? (
              <span className="flex items-center justify-center gap-2"><Loader2 className="w-5 h-5 animate-spin" />Tafadhali subiri...</span>
            ) : isLogin ? '🔐 INGIA' : '🎉 JISAJILI SASA'}
          </button>

          <div className="flex items-center gap-3 my-2">
            <div className="flex-1 h-px" style={{ background: 'rgba(255,20,147,0.2)' }} />
            <span className="text-gray-600 text-sm">au</span>
            <div className="flex-1 h-px" style={{ background: 'rgba(255,20,147,0.2)' }} />
          </div>

          {isLogin && (
            <div className="space-y-3">
              <button type="button" onClick={() => { setQrScannerError(''); setQrLoginStatus(''); setQrScannerOpen(true); }}
                disabled={loading || qrScannerOpen}
                className="w-full py-3.5 rounded-2xl font-bold text-white flex items-center justify-center gap-3 transition-all active:scale-95 disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg,rgba(255,20,147,0.22),rgba(194,24,91,0.16))', border: '1px solid rgba(255,20,147,0.55)' }}>
                <QrCode className="w-5 h-5" /> INGIA KWA QR CODE
              </button>
              <div className="rounded-2xl p-4 space-y-3 text-center" style={{ background: 'rgba(26,8,26,0.95)', border: '1px solid rgba(255,20,147,0.25)' }}>
                <p className="text-white font-bold text-sm">Ingia kwa QR kama WhatsApp Web</p>
                <p className="text-gray-400 text-xs">Fungua Profile kwenye simu iliyoingia, chagua Vifaa Vyangu / Scan QR, kisha elekeza kamera kwenye QR hii.</p>
                {desktopQrImage ? (
                  <div className="inline-block bg-white p-3 rounded-2xl">
                    <img src={desktopQrImage} alt="QR ya kuingia kwenye kompyuta" className="w-56 h-56" />
                  </div>
                ) : null}
                {desktopQrSeconds > 0 && <p className="text-pink-300 text-sm font-mono">{desktopQrSeconds}s</p>}
                <button type="button" onClick={generateDesktopQr} disabled={desktopQrLoading || loading}
                  className="w-full py-3 rounded-xl font-bold text-white disabled:opacity-60"
                  style={{ background: 'linear-gradient(135deg,#FF1493,#C2185B)' }}>
                  {desktopQrLoading ? 'Inatengeneza...' : desktopQrImage ? 'Reload QR Code' : 'Onyesha QR ya Kuingia'}
                </button>
              </div>
              {qrScannerOpen && (
                <div className="rounded-2xl p-4 space-y-3" style={{ background: 'rgba(26,8,26,0.95)', border: '1px solid rgba(255,20,147,0.35)' }}>
                  <div className="flex items-center justify-between">
                    <p className="text-white font-bold text-sm flex items-center gap-2"><Camera className="w-4 h-4 text-pink-400" /> Elekeza kamera kwenye QR</p>
                    <button type="button" onClick={() => { setQrScannerOpen(false); setQrScannerError(''); }} aria-label="Funga kamera" className="text-gray-400 hover:text-white"><X className="w-5 h-5" /></button>
                  </div>
                  <div className="overflow-hidden rounded-xl bg-black">
                    <video ref={qrVideoRef} className="w-full aspect-video object-cover" muted playsInline />
                  </div>
                  <canvas ref={qrCanvasRef} className="hidden" />
                  <p className="text-gray-400 text-xs text-center">Tumia kifaa kingine kufungua Settings/Profile na kuonyesha QR ya kuingia.</p>
                  {qrScannerError && <p role="alert" className="text-red-300 text-xs text-center">{qrScannerError}</p>}
                </div>
              )}
              {qrLoginStatus && <p role="status" aria-live="polite" className="text-xs text-center rounded-xl px-3 py-2" style={{ color: qrLoginStatus.startsWith('Imeshindikana') ? '#fda4af' : '#f9a8d4', background: 'rgba(255,20,147,0.10)' }}>{qrLoginStatus}</p>}
            </div>
          )}


          <button onClick={() => { setEmailMode(mode); setShowEmailAuth(true); }} disabled={loading || emailLoading}
            className="w-full py-3.5 rounded-2xl font-semibold text-white flex items-center justify-center gap-3 transition-all active:scale-95"
            style={{ background: 'rgba(26,8,26,0.9)', border: '1px solid rgba(255,255,255,0.15)' }}>
            <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            {isLogin ? 'Tumia Google email kuingia' : 'Tumia Google email kujisajili'}
          </button>

        </div>

        <p className="text-center text-gray-500 text-sm mt-6">
          {isLogin ? 'Bado huna akaunti? ' : 'Una akaunti tayari? '}
          <button onClick={() => setMode(isLogin ? 'signup' : 'login')} className="text-primary font-bold hover:underline">
            {isLogin ? 'Jisajili bure' : 'Ingia'}
          </button>
        </p>

        <div className="mt-4 p-3 rounded-xl text-center" style={{ background: 'rgba(255,20,147,0.05)', border: '1px solid rgba(255,20,147,0.1)' }}>
          <p className="text-gray-500 text-xs">
            💡 Tatizo la kuingia? Wasiliana na msaada kupitia{' '}
            <button onClick={async () => {
              const { data } = await supabase.from('app_settings').select('value').eq('key', 'whatsapp_support').single();
              const num = ((data?.value) || '+255655299602').replace(/\D/g, '');
              window.open(`https://wa.me/${num}`, '_blank');
            }} className="text-green-400 underline">WhatsApp</button>
          </p>
        </div>
      </div>
    </div>
  );
}
