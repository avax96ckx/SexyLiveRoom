export interface DeviceInfo {
  deviceId: string;
  deviceName: string;
  browser: string;
  os: string;
  deviceType: string;
}

function detectDeviceName(ua: string, platform: string): { deviceName: string; os: string; deviceType: string } {
  const lower = ua.toLowerCase();
  let os = 'Unknown';
  let deviceType = 'desktop';
  let deviceName = 'Kompyuta';
  if (/ipad/.test(lower)) { os = 'iPadOS'; deviceType = 'tablet'; deviceName = 'Apple iPad'; }
  else if (/iphone|ipod/.test(lower)) { os = 'iOS'; deviceType = 'mobile'; deviceName = 'Apple iPhone'; }
  else if (/android/.test(lower)) {
    os = 'Android'; deviceType = /tablet|sm-t\d/i.test(ua) ? 'tablet' : 'mobile';
    const model = ua.match(/Android[^;]*;\s*([^;)]+)/i)?.[1]?.trim() || '';
    const samsung: Record<string,string> = {
      'SM-A075':'Samsung Galaxy A07','SM-A055':'Samsung Galaxy A05','SM-A145':'Samsung Galaxy A14',
      'SM-A155':'Samsung Galaxy A15','SM-A165':'Samsung Galaxy A16','SM-A256':'Samsung Galaxy A25',
      'SM-A356':'Samsung Galaxy A35','SM-A556':'Samsung Galaxy A55','SM-S921':'Samsung Galaxy S24',
      'SM-S931':'Samsung Galaxy S25'
    };
    const match = Object.entries(samsung).find(([key]) => model.includes(key));
    deviceName = match?.[1] || (model && !/build|wv|linux/i.test(model) ? model.replace(/\s*Build.*$/i,'') : 'Simu ya Android');
  } else if (/windows/.test(lower)) { os = 'Windows'; deviceType = 'desktop'; deviceName = 'Windows PC'; }
  else if (/macintosh|mac os/.test(lower)) { os = 'macOS'; deviceType = 'desktop'; deviceName = 'Mac'; }
  else if (/linux/.test(lower)) { os = 'Linux'; deviceType = 'desktop'; deviceName = 'Linux PC'; }

  let browser = 'Browser';
  if (/edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/opr\//i.test(ua) || /opera/i.test(ua)) browser = 'Opera';
  else if (/firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/chrome\//i.test(ua) && !/edg\//i.test(ua)) browser = 'Google Chrome';
  else if (/safari\//i.test(ua) && !/chrome\//i.test(ua)) browser = 'Safari';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  return { deviceName, os, deviceType };
}

export function getDeviceInfo(userId: string): DeviceInfo {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const platform = typeof navigator !== 'undefined' ? navigator.platform || '' : '';
  const details = detectDeviceName(ua, platform);
  let deviceId = '';
  try {
    const key = 'slr_device_id_' + userId;
    deviceId = localStorage.getItem(key) || '';
    if (!deviceId) {
      deviceId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : 'slr-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem(key, deviceId);
    }
  } catch {
    deviceId = 'slr-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
  let browser = 'Browser';
  if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/opr\//i.test(ua) || /opera/i.test(ua)) browser = 'Opera';
  else if (/firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/chrome\//i.test(ua)) browser = 'Google Chrome';
  else if (/safari\//i.test(ua)) browser = 'Safari';
  return { deviceId, deviceName: details.deviceName, browser, os: details.os, deviceType: details.deviceType };
}

export function getDeviceDisplay(userAgent?: string | null) {
  const ua = userAgent || '';
  const details = detectDeviceName(ua, '');
  let browser = 'Browser haijatambuliwa';
  if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/opr\//i.test(ua) || /opera/i.test(ua)) browser = 'Opera';
  else if (/firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/chrome\//i.test(ua)) browser = 'Google Chrome';
  else if (/safari\//i.test(ua)) browser = 'Safari';
  return { ...details, browser };
}
