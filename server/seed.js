// 首次启动种子：一条站长公开使用说明笔记（替代退役的 content/notes/example.md 静态示例轨）。
// 幂等纪律：用 app_meta 键 seed:posts:welcome:v1 记录「已种过」，并用固定 UUID 主键双保险——
// 站长手动删除这条种子帖后，重启服务也不会重新冒出来。
export const WELCOME_POST_ID = '00000000-0000-4000-8000-000000000001';
const SEED_META_KEY = 'seed:posts:welcome:v1';

const WELCOME_BODY = [
  '这里是「牛马打工人的旅行笔记」的笔记与心得页（原朋友投稿、旅行笔记、实况三个入口已合并到这里）。',
  '',
  '## 能看到什么',
  '- **公开**内容：任何人（包括不登录的游客）都能看；地图点位的弹窗里也会直接显示公开心得与「成员评分」。',
  '- **私人**内容：只有你自己能读——**连管理员也读不到私人正文**（服务端在数据库查询层过滤）。',
  '',
  '## 能做什么',
  '- **发心得 / 写笔记**：登录后在本页直接发布，即发即见，不需要等站长审核。支持 Markdown、0–5 评分、标签和关联点位。',
  '- **离线发心得**：点位心得（moment）支持离线暂存到本机 Outbox，联网后自动上传；长文笔记建议联网发布。',
  '- **私人米其林评分**：在「打卡足迹」页给打卡点位按维度打分（餐饮评口味/性价比/等位/环境，酒店评位置/景观/服务/性价比，景点评出片/清净/可达/票价），点「公开为心得」后会同步出现在点位评分区。',
  '- **行程与打卡多设备同步**：登录同一账号后，行程、打卡、评分会自动同步到你的手机和电脑；离线改动联网自动补传。',
  '',
  '没有账号？请联系组长在「我的与成员」页开通（本站仅面向内部小团队，不开放公开注册）。',
].join('\n');

export function ensureSeedData(db, tx) {
  const done = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(SEED_META_KEY);
  if (done) return false;
  const admin = db.prepare("SELECT id, display, username FROM users WHERE role = 'admin' AND disabled = 0 ORDER BY created_at LIMIT 1").get();
  if (!admin) return false;

  tx(() => {
    const now = new Date().toISOString();
    const exists = db.prepare('SELECT id FROM posts WHERE id = ?').get(WELCOME_POST_ID);
    if (!exists) {
      db.prepare(`
        INSERT INTO posts(id, owner_id, kind, visibility, title, body, point_id, rating_json, tags_json, created_at, updated_at)
        VALUES(?, ?, 'note', 'public', ?, ?, '', NULL, ?, ?, ?)
      `).run(
        WELCOME_POST_ID, admin.id, '欢迎使用牛马旅行：笔记、心得与打卡同步', WELCOME_BODY,
        JSON.stringify(['使用指南']), now, now,
      );
    }
    db.prepare('INSERT OR REPLACE INTO app_meta(key, value) VALUES(?, ?)').run(SEED_META_KEY, now);
  });
  return true;
}
