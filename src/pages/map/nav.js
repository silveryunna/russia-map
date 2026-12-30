// 导航跳转门面（纯函数来自 domain/place/navigation.js；剪贴板与原生桥副作用来自 client/ui/place-nav-actions.js；零顶层副作用）
export { navLinks, navHref, mapAppLaunchFor, secondaryNavLinks } from '../../domain/place/navigation.js';
export { tryOpenMapAppNative, copyTextToClipboard } from '../../client/ui/place-nav-actions.js';
