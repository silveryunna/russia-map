// 大图查看器共用动作路由（相册页、点位详情卡、作品流共用；只处理单张照片相关业务操作）
import { openOptionSheet } from '../ui/option-sheet.js';
import { openPlacePicker } from '../ui/place-picker-sheet.js';

export const FULL_VIEWER_ACTIONS = [
  { id: 'favorite', label: '标星' },
  { id: 'cover', label: '设为封面' },
  { id: 'album', label: '加入相册' },
  { id: 'visibility', label: '可见性' },
  { id: 'place', label: '挂到点位' },
  { id: 'open-place', label: '看所在点位' },
  { id: 'delete', label: '移入回收站' },
];

export async function handlePhotoViewerAction(actionId, photo, viewer, { api, points = [], onToast, onOpenPlace, onAfterChange } = {}) {
  const toast = onToast || (() => {});
  if (!photo) return;
  try {
    if (actionId === 'favorite') {
      if (!photo.mine) { toast('只能标星自己的照片'); return; }
      const r = await api.patchPhoto(photo.id, { isFavorite: !photo.isFavorite });
      viewer.updateItem(r.photo);
      toast(r.photo.isFavorite ? '已加入精选' : '已取消标星');
    } else if (actionId === 'visibility') {
      if (!photo.mine) { toast('只能修改自己照片的可见性'); return; }
      openOptionSheet({
        title: '设置照片可见性', hint: '修改后立即生效，旧链接不能越权查看',
        options: [
          { value: 'private', label: '仅自己可见', hint: 'private' },
          { value: 'team', label: '团队可见', hint: '登录团员可读' },
          { value: 'public', label: '公开', hint: '所有人可读' },
        ],
        onPick: async (v) => {
          try {
            const r = await api.patchPhoto(photo.id, { visibility: v });
            viewer.updateItem(r.photo);
            toast('可见性已更新');
            if (onAfterChange) onAfterChange('visibility', photo.id);
          } catch (e) { toast(e.message || '修改失败'); }
        },
      });
    } else if (actionId === 'place') {
      if (!photo.mine) { toast('只能给自己的照片挂点'); return; }
      openPlacePicker({
        points, title: '挂到哪个点位', initialQuery: '', allowClear: true,
        onPick: async (p) => {
          try {
            const r = await api.patchPhoto(photo.id, { placeId: p ? p.id : '' });
            viewer.updateItem(r.photo);
            toast(p ? `已挂到「${p.name}」` : '已取消点位关联');
            if (onAfterChange) onAfterChange('place', photo.id);
          } catch (e) { toast(e.message || '挂点失败'); }
        },
      });
    } else if (actionId === 'cover') {
      if (!photo.mine) { toast('只能将自己拍的照片设为点位封面'); return; }
      openPlacePicker({
        points, title: '设为哪个点位的封面', allowClear: false,
        onPick: async (p) => {
          if (!p) return;
          try {
            // 确保照片挂在该点位并设为本人封面
            await api.patchPhoto(photo.id, { placeId: p.id });
            const r = await api.patchPhoto(photo.id, { isCover: true });
            viewer.updateItem(r.photo);
            toast(`已设为「${p.name}」封面（你看到的视角）`);
            if (onAfterChange) onAfterChange('cover', photo.id);
          } catch (e) { toast(e.message || '设置封面失败'); }
        },
      });
    } else if (actionId === 'album') {
      if (!photo.mine) { toast('只能整理自己的照片'); return; }
      const { albums } = await api.listAlbums('mine');
      const opts = [{ value: '__new__', label: '＋ 新建相册并放入', hint: '' }, ...(albums || []).map((a) => ({ value: a.id, label: a.title, hint: `${a.count || 0} 张` }))];
      openOptionSheet({
        title: '加入相册（可多相册共存）',
        options: opts,
        onPick: async (val) => {
          try {
            if (val === '__new__') {
              const title = photo.note ? photo.note.slice(0, 20) : '我的相册';
              const c = await api.createAlbum({ title, visibility: photo.visibility || 'private' });
              await api.addAlbumItems(c.album.id, [photo.id]);
              toast(`已新建并加入「${c.album.title}」`);
            } else {
              await api.addAlbumItems(val, [photo.id]);
              const target = (albums || []).find((a) => a.id === val);
              toast(`已加入「${target ? target.title : '相册'}」`);
            }
            if (onAfterChange) onAfterChange('album', photo.id);
          } catch (e) { toast(e.message || '加入相册失败'); }
        },
      });
    } else if (actionId === 'open-place') {
      const pid = Array.isArray(photo.placeIds) && photo.placeIds[0];
      if (!pid) { toast('这张照片暂未关联点位，可点「挂到点位」'); return; }
      if (onOpenPlace) onOpenPlace(pid);
      else window.location.href = './map.html?pid=' + encodeURIComponent(pid);
    } else if (actionId === 'delete') {
      if (!photo.mine) { toast('只能删除自己的照片'); return; }
      await api.deletePhoto(photo.id);
      viewer.removeById(photo.id);
      toast('已移入「最近删除」（30 天内可恢复）');
      if (onAfterChange) onAfterChange('delete', photo.id);
    }
  } catch (e) {
    toast((e && e.message) || '操作失败');
  }
}
