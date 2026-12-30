// 点位外部导航与原生地图 App 拉起参数（纯函数领域层：零 DOM / 零 window / 零 navigator 副作用；副作用见 client/ui/place-nav-actions.js）
// 默认口径（拍板 4A）：国内默认高德、俄罗斯默认 Yandex、其它地区默认 Google。
// 坐标规则：高德使用 GCJ-02（在此转换一次并仅一次，原生桥接收已拼好的 URI 不再转坐标）；Yandex/Google 使用 WGS84。
import { wgs2gcj } from '../geo/coords.js';
import { countryOfPoint } from '../map/lens-filter.js';

export function isChinaPlace(p = {}) {
  return countryOfPoint(p) === '中国' || p.region === 'cn' || p.country === '中国';
}

export function isRussiaPlace(p = {}) {
  return countryOfPoint(p) === '俄罗斯';
}

export function navLinks(p = {}) {
  const lat = Number(p.lat), lon = Number(p.lon);
  const q = `${lat},${lon}`;
  const n = {
    yandexPin: `https://yandex.ru/maps/?pt=${lon},${lat}&ll=${lon},${lat}&z=17&l=map`,
    yandexNav: `https://yandex.ru/maps/?rtext=~${lat},${lon}&rtt=auto`,
    googlePin: `https://www.google.com/maps/search/?api=1&query=${q}`,
    googleNav: `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=transit&dir_action=navigate`,
  };
  if (isChinaPlace(p) || isChinaPlaceByLegacyCity(p.city)) {
    const [glat, glon] = wgs2gcj(lat, lon);
    const name = encodeURIComponent(p.name || '');
    n.amapPin = `https://uri.amap.com/marker?position=${glon},${glat}&name=${name}&src=travelmap`;
    n.amapNav = `https://uri.amap.com/navigation?to=${glon},${glat},${name}&mode=transit&policy=1&src=travelmap&callnative=1`;
  }
  return n;
}

const LEGACY_CN_EXTRA = ['文昌', '海口', '北京', '上海'];
function isChinaPlaceByLegacyCity(city) { return LEGACY_CN_EXTRA.includes(city); }

/** 主行动导航目标（网页 <a> 默认目标；iOS 非中国区给 Apple 地图） */
export function navHref(p = {}, nav = navLinks(p), opts = {}) {
  const ua = typeof opts.ua === 'string' ? opts.ua : '';
  if (isChinaPlace(p) && (nav.amapNav || nav.amapPin)) {
    return { href: nav.amapNav || nav.amapPin, label: '高德导航', appKey: 'amap', blank: true };
  }
  if (/iPad|iPhone|iPod/.test(ua) || opts.ios === true) {
    return { href: `https://maps.apple.com/?daddr=${p.lat},${p.lon}&dirflg=r`, label: 'Apple地图导航', appKey: 'apple', blank: true };
  }
  if (isRussiaPlace(p)) {
    return { href: nav.yandexNav, label: 'Yandex 导航', appKey: 'yandex', blank: true };
  }
  return { href: nav.googleNav || nav.googlePin, label: 'Google 导航', appKey: 'google', blank: true };
}

/** 原生壳直拉地图 App 所需参数（供 NativeShell.openExternalUrl 调用；坐标只在此处转一次） */
export function mapAppLaunchFor(p = {}) {
  const nav = navLinks(p);
  const name = encodeURIComponent(p.name || '目的地');
  if (isChinaPlace(p)) {
    const [glat, glon] = wgs2gcj(Number(p.lat), Number(p.lon));
    return {
      appKey: 'amap', label: '高德地图', packageName: 'com.autonavi.minimap',
      schemeUrl: `amapuri://route/plan/?dlat=${glat}&dlon=${glon}&dname=${name}&dev=0&t=0`,
      webUrl: nav.amapNav || nav.amapPin || nav.googleNav,
    };
  }
  if (isRussiaPlace(p)) {
    return {
      appKey: 'yandex', label: 'Yandex 地图', packageName: 'ru.yandex.yandexmaps',
      schemeUrl: `yandexmaps://maps.yandex.ru/?rtext=~${p.lat}%2C${p.lon}&rtt=auto`,
      webUrl: nav.yandexNav,
    };
  }
  return {
    appKey: 'google', label: 'Google 地图', packageName: 'com.google.android.apps.maps',
    schemeUrl: `google.navigation:q=${p.lat},${p.lon}`,
    webUrl: nav.googleNav,
  };
}

/** 轻文字次级链接（查看位置 pin 与官网，区别于主按钮「导航」，不再出现两个相似「跳转XX」按钮） */
export function secondaryNavLinks(p = {}, { includeMapLocate = false } = {}) {
  const nav = navLinks(p);
  const out = [];
  if (nav.amapPin) out.push({ key: 'amapPin', label: '高德位置', href: nav.amapPin, blank: true });
  out.push({ key: 'yandexPin', label: 'Yandex 查看', href: nav.yandexPin, blank: true });
  out.push({ key: 'googlePin', label: 'Google 查看', href: nav.googlePin, blank: true });
  if (typeof p.url === 'string' && /^https?:\/\//.test(p.url)) out.push({ key: 'site', label: '官方网站', href: p.url, blank: true });
  if (includeMapLocate) out.push({ key: 'mapView', label: '在地图查看', href: `./map.html?pid=${encodeURIComponent(p.id || '')}`, blank: false });
  return out;
}
