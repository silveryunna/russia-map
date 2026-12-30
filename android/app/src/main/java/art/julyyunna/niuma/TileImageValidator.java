package art.julyyunna.niuma;

/**
 * 瓦片图片字节校验器（纯 JDK 实现，零 Android 依赖，可在 JVM 单测直接运行）。
 * 用途（方案 4A）：杜绝错误页 HTML/JSON、截断坏图、以及原生 1×1 占位透明像素被当作瓦片写入或永久缓存。
 * 注意：
 *  - 只校验图片格式魔数与基本结构完整性（PNG IHDR 尺寸与 IEND 尾、JPEG SOI/EOI、WebP RIFF 长度），
 *    绝不按「像素颜色是否单一」拒收瓦片——全蓝海洋、全透明注记 cva_w 都是完全合法的真实瓦片！
 *  - 通过 PNG IHDR 宽高 >= 16 拒绝 1×1（含原生 70 字节占位图）等退化小像素块，而正常 256×256 注记层不受影响。
 */
public final class TileImageValidator {
    private TileImageValidator() {}

    private static int readIntBE(byte[] b, int off) {
        return ((b[off] & 0xff) << 24) | ((b[off + 1] & 0xff) << 16) | ((b[off + 2] & 0xff) << 8) | (b[off + 3] & 0xff);
    }

    private static boolean isPng(byte[] b) {
        if (b.length < 33) return false;
        final int[] sig = { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A };
        for (int i = 0; i < 8; i++) if ((b[i] & 0xff) != sig[i]) return false;
        // 第一个 chunk 必须是 IHDR（长度字段恒为 13，大端 b[8..11] = 0,0,0,13）
        if (b[8] != 0 || b[9] != 0 || b[10] != 0 || b[11] != 13) return false;
        if (b[12] != 'I' || b[13] != 'H' || b[14] != 'D' || b[15] != 'R') return false;
        long w = readIntBE(b, 16) & 0xffffffffL;
        long h = readIntBE(b, 20) & 0xffffffffL;
        if (w < 16 || h < 16 || w > 4096 || h > 4096) return false;
        // IEND 块类型固定位于倒数第 8..5 字节（后 4 字节为 CRC），拒绝下载截断的半截 PNG
        int n = b.length;
        return b[n - 8] == 'I' && b[n - 7] == 'E' && b[n - 6] == 'N' && b[n - 5] == 'D';
    }

    private static boolean isJpeg(byte[] b) {
        if (b.length < 64) return false;
        if ((b[0] & 0xff) != 0xFF || (b[1] & 0xff) != 0xD8) return false;
        // 允许部分编码器在 FFD9 后追加少量填充，在最后 32 字节内寻找 EOI
        int from = Math.max(2, b.length - 32);
        for (int i = b.length - 2; i >= from; i--) {
            if ((b[i] & 0xff) == 0xFF && (b[i + 1] & 0xff) == 0xD9) return true;
        }
        return false;
    }

    private static boolean isWebp(byte[] b) {
        if (b.length < 32) return false;
        if (b[0] != 'R' || b[1] != 'I' || b[2] != 'F' || b[3] != 'F') return false;
        if (b[8] != 'W' || b[9] != 'E' || b[10] != 'B' || b[11] != 'P') return false;
        long riffSize = ((long) b[4] & 0xff) | (((long) b[5] & 0xff) << 8) | (((long) b[6] & 0xff) << 16) | (((long) b[7] & 0xff) << 24);
        long expectedTotal = riffSize + 8L;
        return riffSize > 0 && expectedTotal <= b.length + 1L;
    }

    /** 是否为合法可缓存瓦片图片字节 */
    public static boolean isValidTileBytes(byte[] b) {
        if (b == null || b.length < 24 || b.length > 2_000_000) return false;
        return isPng(b) || isJpeg(b) || isWebp(b);
    }
}
