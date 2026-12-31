package art.julyyunna.niuma;

/**
 * 原生上传队列纯逻辑判定（纯 JDK，零 Android / org.json 依赖，供 NativePureLogicTest 在 JVM 直测）：
 * 与前端 src/domain/photo/upload-batch.js 状态口径一致。
 */
public final class UploadBatchPolicy {
    public static final long DONE_RETENTION_MS = 7L * 24L * 60L * 60L * 1000L; // 已完成凭据保留 7 天（默认）

    private UploadBatchPolicy() {}

    /** 未落库且仍在预处理/排队/上传中的状态（不包含 failed 与 done） */
    public static boolean isInFlightStatus(String status) {
        return "preparing".equals(status) || "pending".equals(status) || "uploading".equals(status);
    }

    /** 重试时是否需要重新走原图压缩（本地 view.jpg 已不存在但还留有 sourceUri 时，绝不能直接当 pending 上传空图） */
    public static boolean isRetryRecompressNeeded(boolean hasViewFile, String sourceUri) {
        return !hasViewFile && sourceUri != null && !sourceUri.isEmpty();
    }

    /** done 凭据到期清理判定（createdAt/doneAt 任一有效时间锚点超过 ttl 才清理） */
    public static boolean shouldPruneDone(String status, long anchorMs, long nowMs, long ttlMs) {
        return "done".equals(status) && anchorMs > 0L && nowMs - anchorMs > ttlMs;
    }

    /** 按 batchId 过滤：filter 为空串/null 表示不过滤返回全部 */
    public static boolean matchesBatch(String itemBatchId, String filterBatchId) {
        if (filterBatchId == null || filterBatchId.isEmpty()) return true;
        return filterBatchId.equals(itemBatchId == null ? "" : itemBatchId);
    }
}
