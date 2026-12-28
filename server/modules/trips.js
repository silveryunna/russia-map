// 公开行程只读分享接口（游客可看 public；private 仅本人 200，他人/admin 一律 404 不暴露存在性）。
// 写入走 /sync/push（统一幂等与 revision 乐观锁），这里只提供公开浏览与单条读取。
import { projectPublicTrip, projectPublicTripSummary } from '../../src/domain/trip/public-view.js';

export function registerTripRoutes(app, { db }) {
  app.get('/api/v1/trips/shared', async () => {
    const rows = db.prepare(`
      SELECT t.*, u.display AS author_display, u.username AS author_username
      FROM trips t JOIN users u ON u.id = t.owner_id
      WHERE t.visibility = 'public' AND t.deleted_at IS NULL
      ORDER BY t.updated_at_ms DESC
      LIMIT 100
    `).all();
    return {
      trips: rows.map((r) => {
        let trip = {};
        try { trip = JSON.parse(r.data_json); } catch { trip = {}; }
        return projectPublicTripSummary(trip, r.author_display || r.author_username);
      }),
    };
  });

  app.get('/api/v1/trips/:id', async (req, reply) => {
    const rows = db.prepare(`
      SELECT t.*, u.display AS author_display, u.username AS author_username
      FROM trips t JOIN users u ON u.id = t.owner_id
      WHERE t.id = ? AND t.deleted_at IS NULL
      ORDER BY (t.owner_id = ?) DESC
      LIMIT 5
    `).all(String(req.params.id || ''), req.user ? req.user.id : '');
    // 优先展示本人的（若用户自己有一个同 id 行程），否则展示公开的那条
    const mine = req.user ? rows.find((r) => r.owner_id === req.user.id) : null;
    const pub = rows.find((r) => r.visibility === 'public');
    const row = mine || pub;
    if (!row) return reply.code(404).send({ error: '行程不存在或未公开' });
    const trip = JSON.parse(row.data_json || '{}');
    const author = row.author_display || row.author_username;
    if (mine) {
      return { trip: { ...trip, visibility: row.visibility, serverRevision: row.revision }, author, owner: true };
    }
    return { trip: projectPublicTrip(trip, author), author, owner: false };
  });
}
