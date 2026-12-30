import { findCategoryNode } from './registry.js';
// 厚块漏板图形注册表（纯 SVG 内层片段，viewBox 0 0 24 24，currentColor 着色）
export const STENCIL_ICONS = {
  "food.dining": "<rect x=\"3\" y=\"6\" width=\"12\" height=\"14\"/><rect x=\"2\" y=\"3\" width=\"14\" height=\"2.4\"/><rect x=\"15\" y=\"8\" width=\"7\" height=\"2.4\"/><rect x=\"15\" y=\"15.6\" width=\"7\" height=\"2.4\"/><rect x=\"19.6\" y=\"8\" width=\"2.4\" height=\"10\"/>",
  "stay.lodging": "<rect x=\"2\" y=\"4\" width=\"3\" height=\"15\"/><rect x=\"6\" y=\"6\" width=\"5\" height=\"4\"/><polygon points=\"5,11 20,11 22,13 22,17 5,17\"/><rect x=\"2\" y=\"17.5\" width=\"20\" height=\"3\"/>",
  "culture.museum": "<polygon points=\"12,1.8 22.5,8.3 1.5,8.3\"/><rect x=\"2\" y=\"9.4\" width=\"20\" height=\"2\"/><rect x=\"4\" y=\"12.4\" width=\"3\" height=\"6.6\"/><rect x=\"10.5\" y=\"12.4\" width=\"3\" height=\"6.6\"/><rect x=\"17\" y=\"12.4\" width=\"3\" height=\"6.6\"/><rect x=\"2\" y=\"20\" width=\"20\" height=\"2.4\"/>",
  "culture.religion": "<path d=\"M4 21V11l8-7 8 7v10H4z M9.8 18.6v-4.6a2.2 2.2 0 0 1 4.4 0v4.6H9.8z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><rect x=\"11\" y=\"0.6\" width=\"2\" height=\"4.8\"/><rect x=\"9.5\" y=\"1.9\" width=\"5\" height=\"1.8\"/>",
  "culture.palace": "<path d=\"M3 21V6h3V3h4v3h4V3h4v3h3v15H3z M9.6 17v-5.4a2.4 2.4 0 0 1 4.8 0V17H9.6z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/>",
  "culture.memorial": "<path d=\"M12 1.4l3.8 5.1V18H8.2V6.5L12 1.4z M11 7.2h2v7h-2z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><rect x=\"5.5\" y=\"18.6\" width=\"13\" height=\"3.4\"/>",
  "culture.heritage-industry": "<path d=\"M2 21V11l5-3v3l5-3v3l5-3v13H2z M4 14.5h10v2.4H4z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><rect x=\"18.2\" y=\"3\" width=\"3.4\" height=\"18\"/>",
  "culture.tech-heritage": "<path d=\"M12 1.8c4 3.2 5.2 8.4 5.2 12.4H6.8C6.8 10.2 8 5 12 1.8z M14.3 9.5a2.3 2.3 0 1 0-4.6 0 2.3 2.3 0 1 0 4.6 0z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><polygon points=\"7,12.5 2.5,18.5 7,18.5\"/><polygon points=\"17,12.5 21.5,18.5 17,18.5\"/><polygon points=\"9.5,15.5 14.5,15.5 12,22.5\"/>",
  "sight.architecture": "<path d=\"M3 21V4h7.5v17H3z M5.2 7h3.4v2H5.2z M5.2 11h3.4v2H5.2z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><path d=\"M12 21V8h4.5L21 11.5V21h-9z M14 11.5h4.5v2H14z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/>",
  "sight.landmark": "<path d=\"M6 2h12l4 4v12l-4 4H6l-4-4V6l4-4z M7.5 5.5h9l2 2v9l-2 2h-9l-2-2v-9l2-2z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><polygon points=\"12,6.8 13.6,10.4 17.2,12 13.6,13.6 12,17.2 10.4,13.6 6.8,12 10.4,10.4\"/>",
  "sight.urban-memory": "<path d=\"M3 4h18a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M10.6 12a2.6 2.6 0 1 0-5.2 0 2.6 2.6 0 1 0 5.2 0z M18.6 12a2.6 2.6 0 1 0-5.2 0 2.6 2.6 0 1 0 5.2 0z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><polygon points=\"7.5,17.2 16.5,17.2 15.5,20 8.5,20\"/>",
  "sight.neighborhood": "<polygon points=\"2,3 10,3 10,10 2,10\"/><polygon points=\"14,3 22,3 22,9 20,10 14,10\"/><polygon points=\"2,14 10,14 10,21 4,21 2,19\"/><polygon points=\"14,14 22,14 22,21 14,21\"/>",
  "sight.viewpoint": "<path d=\"M22 12a10 10 0 1 0-20 0 10 10 0 1 0 20 0z M18.5 12a6.5 6.5 0 1 0-13 0 6.5 6.5 0 1 0 13 0z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><rect x=\"11\" y=\"0.3\" width=\"2\" height=\"7\"/><rect x=\"11\" y=\"16.7\" width=\"2\" height=\"7\"/><rect x=\"0.3\" y=\"11\" width=\"7\" height=\"2\"/><rect x=\"16.7\" y=\"11\" width=\"7\" height=\"2\"/><rect x=\"10.8\" y=\"10.8\" width=\"2.4\" height=\"2.4\"/>",
  "sight.library": "<path d=\"M2 14h20v7H2z M4.6 16.2h14.8v2.6H4.6z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><path d=\"M4 5h16v7H4z M6.4 7.2h11.2v2.6H6.4z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/>",
  "nature.park": "<polygon points=\"12,1.4 18.8,8.6 5.2,8.6\"/><polygon points=\"12,5.8 21,14.6 3,14.6\"/><polygon points=\"12,10.6 22.5,20 1.5,20\"/><rect x=\"10.2\" y=\"19.4\" width=\"3.6\" height=\"3.8\"/>",
  "nature.beach": "<rect x=\"15\" y=\"2\" width=\"6\" height=\"6\"/><g transform=\"rotate(-8 12 14)\"><rect x=\"2\" y=\"11\" width=\"15\" height=\"2.8\"/><rect x=\"7\" y=\"15\" width=\"15\" height=\"2.8\"/><rect x=\"2\" y=\"19\" width=\"15\" height=\"2.8\"/></g>",
  "ent.performance": "<path d=\"M2 5h20v4.5a2.5 2.5 0 0 0 0 5V19H2v-4.5a2.5 2.5 0 0 0 0-5V5z M5.5 9h2v2h-2z M5.5 13h2v2h-2z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><polygon points=\"15,8.2 17.6,12 15,15.8 12.4,12\"/>",
  "ent.shopping": "<polygon points=\"3,8 21,8 22.5,21 1.5,21\"/><rect x=\"7\" y=\"2\" width=\"10\" height=\"2.2\"/><rect x=\"7\" y=\"2\" width=\"2.2\" height=\"6\"/><rect x=\"14.8\" y=\"2\" width=\"2.2\" height=\"6\"/>",
  "transit.metro": "<path d=\"M2 21V3h4.5L12 11.5 17.5 3H22v18h-4V10.5L12 19 6 10.5V21H2z\"/>",
  "transit.rail": "<path d=\"M5 2h14l2 3v12l-3 3H6l-3-3V5l2-3z M5 6h14v6H5z M6.5 14h3v2.6h-3z M14.5 14h3v2.6h-3z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><polygon points=\"6,20 10,20 8.5,23 4.5,23\"/><polygon points=\"14,20 18,20 19.5,23 15.5,23\"/>",
  "transit.airport": "<path d=\"M11 1.4h2l1 7 8 5v2.6l-8-2v4l3 2.5v2H7v-2l3-2.5v-4l-8 2V13.4l8-5z\"/>",
  "transit.hub": "<rect x=\"10.8\" y=\"1.5\" width=\"2.4\" height=\"21\"/><polygon points=\"3,3.5 14.5,3.5 14.5,9.5 3,9.5 0.5,6.5\"/><polygon points=\"9.5,12.5 21,12.5 23.5,15.5 21,18.5 9.5,18.5\"/>",
  "transit.water": "<rect x=\"10\" y=\"1\" width=\"4\" height=\"2.2\"/><rect x=\"7\" y=\"3.6\" width=\"10\" height=\"5.6\"/><polygon points=\"1,10.5 23,10.5 19,17 5,17\"/><rect x=\"2\" y=\"19.2\" width=\"9\" height=\"2.6\"/><rect x=\"13\" y=\"19.2\" width=\"9\" height=\"2.6\"/>",
  "help-circle": "<path d=\"M6 2h12l4 4v12l-4 4H6l-4-4V6l4-4z M7.5 5.5h9l2 2v9l-2 2h-9l-2-2v-9l2-2z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\"/><rect x=\"10.6\" y=\"6.4\" width=\"2.8\" height=\"7\"/><rect x=\"10.6\" y=\"14.8\" width=\"2.8\" height=\"2.8\"/>"
};

export function stencilInner(categoryIdOrKey) {
  let body = STENCIL_ICONS[categoryIdOrKey];
  if (!body && categoryIdOrKey) {
    const node = findCategoryNode(categoryIdOrKey);
    if (node && node.stencilKey) body = STENCIL_ICONS[node.stencilKey];
  }
  if (!body) body = STENCIL_ICONS['help-circle'];
  return '<g fill="currentColor" stroke="none">' + body + '</g>';
}
