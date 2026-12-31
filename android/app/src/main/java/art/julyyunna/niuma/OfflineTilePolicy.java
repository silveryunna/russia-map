package art.julyyunna.niuma;

/**
 * 离线瓦片容量与队列状态纯策略（纯 JDK，零 Android 依赖，JVM 直接单测）。
 * 容量规则借鉴 MapLibre Native OfflineManager 官方法则：
 *  - 离线包优先，离线包占用从浏览自动缓存（ambient cache）额度中扣减；
 *  - 浏览缓存额度绝不限制/挤死离线包下载；离线包下载只受总预算与物理剩余磁盘保护。
 */
public final class OfflineTilePolicy {
    private OfflineTilePolicy() {}

    public static long ambientBudgetBytes(long totalBudgetBytes, long packUsedBytes, long maxAmbientBytes) {
        long total = Math.max(0L, totalBudgetBytes);
        long used = Math.max(0L, packUsedBytes);
        long capFromTotal = Math.max(0L, total - used);
        if (maxAmbientBytes > 0L) return Math.min(capFromTotal, maxAmbientBytes);
        return capFromTotal;
    }

    /** 单包运行结束后的落盘状态 */
    public static String completedStatus(long done, long total) {
        return (total > 0L && done >= total) ? "done" : "partial";
    }

    /** 允许运行/排队的状态白名单（UI 与原生只接受这一组状态值） */
    public static boolean isKnownStatus(String st) {
        if (st == null) return false;
        switch (st) {
            case "queued": case "running": case "paused": case "done":
            case "partial": case "error": case "outdated": return true;
            default: return false;
        }
    }
}
