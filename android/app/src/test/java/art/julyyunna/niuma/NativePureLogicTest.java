package art.julyyunna.niuma;

import static org.junit.Assert.*;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.Rule;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

public class NativePureLogicTest {

    @Rule
    public TemporaryFolder temp = new TemporaryFolder();

    @Test
    public void rollbackReloadGuardPreventsInfiniteFlicker() {
        // 已经是内置模式（capPath 为空）：无论怎么调都绝不触发 loadUrl 重载
        assertFalse(UiBundleManager.shouldReloadOnRollback("", 0L, 100000L));
        assertFalse(UiBundleManager.shouldReloadOnRollback(null, 0L, 100000L));
        // 外部目录模式：允许首次回滚重载；但 60 秒内重复回滚触发保险丝不再重载（防无限刷新闪烁）
        assertTrue(UiBundleManager.shouldReloadOnRollback("/data/data/x/files/ui-bundles/v1", 0L, 100000L));
        assertFalse(UiBundleManager.shouldReloadOnRollback("/data/data/x/files/ui-bundles/v1", 90000L, 120000L));
        assertTrue(UiBundleManager.shouldReloadOnRollback("/data/data/x/files/ui-bundles/v1", 10000L, 100000L));
    }

    @Test
    public void tileUrlMatcherStrictStyleBuckets() {
        assertArrayEquals(new String[]{ "amap:s7", "3", "6", "2" },
            TileUrlMatcher.match("https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x=6&y=2&z=3"));
        assertNull(TileUrlMatcher.match("https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x=6&y=2&z=3"));
        assertNull(TileUrlMatcher.match("https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&style=6&x=6&y=2&z=3"));

        assertEquals(Arrays.asList("amap:s7"), TileGridMath.layerKeysForProvider("amap"));
        assertTrue(TileGridMath.buildUpstreamUrl("https://julyyunna.art", "amap:s7", 3, 6, 2, 0).contains("style=7"));

        assertArrayEquals(new String[]{ "tencent", "3", "4", "2" },
            TileUrlMatcher.match("https://rt0.map.gtimg.com/realtimerender?z=3&x=4&y=5&type=vector&style=0"));
        assertNull(TileUrlMatcher.match("https://p0.map.gtimg.com/sateTiles?z=3&x=4&y=5&type=1&style=0"));

        assertArrayEquals(new String[]{ "tdt:cva_w", "5", "26", "12" },
            TileUrlMatcher.match("https://localhost/tdt/DataServer?T=cva_w&x=26&y=12&l=5"));
        assertNull(TileUrlMatcher.match("https://localhost/tdt/DataServer?T=img_w&x=26&y=12&l=5"));

        assertArrayEquals(new String[]{ "esri-street", "10", "800", "400" },
            TileUrlMatcher.match("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/10/400/800"));
        assertNull(TileUrlMatcher.match("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/10/400/800"));
        assertNull(TileUrlMatcher.match("not a url"));
    }

    @Test
    public void tileGridXyzAndTmsConsistent() {
        assertEquals(2, TileGridMath.lon2x(0, 2));
        assertEquals(2, TileGridMath.lat2y(0, 2));
        assertTrue(TileGridMath.lat2y(60, 10) < TileGridMath.lat2y(50, 10)); // 北在上
        for (int z = 1; z <= 18; z += 4) {
            for (int y = 0; y < (1 << z); y += Math.max(1, (1 << z) / 7)) {
                assertEquals(y, TileGridMath.xyzToTmsY(TileGridMath.xyzToTmsY(y, z), z));
            }
        }
        String tencentUrl = TileGridMath.buildUpstreamUrl("https://example.test", "tencent", 2, 1, 2, 0);
        assertTrue(tencentUrl.contains("x=1") && tencentUrl.contains("y=1") && tencentUrl.contains("z=2"));
        String tdtUrl = TileGridMath.buildUpstreamUrl("https://julyyunna.art", "tdt:cva_w", 5, 26, 12, 0);
        assertEquals("https://julyyunna.art/tdt/DataServer?T=cva_w&x=26&y=12&l=5", tdtUrl);

        assertEquals(2, TileGridMath.layerKeysForProvider("tianditu").size());
        TileGridMath.Estimate a = TileGridMath.estimate("amap", 36, 55, 38, 56, 10, 11);
        TileGridMath.Estimate t = TileGridMath.estimate("tianditu", 36, 55, 38, 56, 10, 11);
        assertNull(a.error);
        assertEquals(a.cells * 2, t.totalTiles);
        TileGridMath.Estimate huge = TileGridMath.estimate("amap", -180, -85, 180, 85, 1, 18);
        assertNotNull(huge.error);
    }

    private static byte[] makeZip(Map<String, byte[]> files) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(bos)) {
            for (Map.Entry<String, byte[]> e : files.entrySet()) {
                zos.putNextEntry(new ZipEntry(e.getKey()));
                zos.write(e.getValue());
                zos.closeEntry();
            }
        }
        return bos.toByteArray();
    }

    @Test
    public void zipSlipRejectedAndHashVerificationCatchesTamper() throws Exception {
        byte[] htmlBytes = "<!doctype html><html><body>ok</body></html>".getBytes(StandardCharsets.UTF_8);
        byte[] mapBytes = "<!doctype html><html><body>map</body></html>".getBytes(StandardCharsets.UTF_8);
        byte[] jsBytes = "console.log('m2')".getBytes(StandardCharsets.UTF_8);

        Map<String, byte[]> goodFiles = new HashMap<>();
        goodFiles.put("index.html", htmlBytes);
        goodFiles.put("map.html", mapBytes);
        goodFiles.put("assets/a.js", jsBytes);
        goodFiles.put(ZipBundleVerifier.MANIFEST_NAME, "{}".getBytes(StandardCharsets.UTF_8));
        byte[] zipBytes = makeZip(goodFiles);

        File outDir = new File(temp.getRoot(), "bundle-ok");
        ZipBundleVerifier.unzipSafely(new ByteArrayInputStream(zipBytes), outDir);

        Map<String, String> sha = new HashMap<>();
        Map<String, Long> sizes = new HashMap<>();
        sha.put("index.html", ZipBundleVerifier.sha256Bytes(htmlBytes)); sizes.put("index.html", (long) htmlBytes.length);
        sha.put("map.html", ZipBundleVerifier.sha256Bytes(mapBytes)); sizes.put("map.html", (long) mapBytes.length);
        sha.put("assets/a.js", ZipBundleVerifier.sha256Bytes(jsBytes)); sizes.put("assets/a.js", (long) jsBytes.length);

        ZipBundleVerifier.verifyDirectory(outDir, sha, sizes, Arrays.asList("index.html", "map.html"));

        // 篡改一个文件内容必须被 sha256 校验拦截
        Files.write(new File(outDir, "assets/a.js").toPath(), "tampered".getBytes(StandardCharsets.UTF_8));
        try {
            ZipBundleVerifier.verifyDirectory(outDir, sha, sizes, Arrays.asList("index.html", "map.html"));
            fail("篡改文件必须校验失败");
        } catch (IOException expected) {
            assertTrue(expected.getMessage().contains("SHA-256") || expected.getMessage().contains("大小"));
        }

        // 清单外夹带文件也必须拦截
        Files.write(new File(outDir, "assets/evil.js").toPath(), "alert(1)".getBytes(StandardCharsets.UTF_8));
        try {
            ZipBundleVerifier.verifyDirectory(outDir, sha, sizes, Arrays.asList("index.html", "map.html"));
            fail("清单外文件必须拦截");
        } catch (IOException expected) { }

        // Zip Slip 攻击样本：解压抛错且目录外绝不产生文件
        Map<String, byte[]> evilFiles = new HashMap<>();
        evilFiles.put("../escape-pwn.txt", "pwn".getBytes(StandardCharsets.UTF_8));
        byte[] evilZip = makeZip(evilFiles);
        File parentForEvil = new File(temp.getRoot(), "evil-parent");
        parentForEvil.mkdirs();
        File targetSub = new File(parentForEvil, "extract");
        try {
            ZipBundleVerifier.unzipSafely(new ByteArrayInputStream(evilZip), targetSub);
            fail("Zip Slip 必须被拒绝");
        } catch (IOException expected) { }
        assertFalse(new File(parentForEvil, "escape-pwn.txt").exists());
        assertFalse(new File(temp.getRoot(), "escape-pwn.txt").exists());

        // 绝对路径 entry 也拒绝
        Map<String, byte[]> absFiles = new HashMap<>();
        absFiles.put("/abs-pwn.txt", "pwn".getBytes(StandardCharsets.UTF_8));
        try {
            ZipBundleVerifier.unzipSafely(new ByteArrayInputStream(makeZip(absFiles)), new File(parentForEvil, "abs-target"));
            fail("绝对路径必须被拒绝");
        } catch (IOException expected) { }
    }

    @Test
    public void multipartBuildsValidBodyWithBinaryPayload() throws Exception {
        String boundary = "----TestBoundary123";
        List<MultipartBuilder.Field> fields = new ArrayList<>();
        fields.add(new MultipartBuilder.Field("clientId", "uuid-1234"));
        fields.add(new MultipartBuilder.Field("visibility", "private"));
        byte[] bin = new byte[]{ 0x00, (byte) 0xff, (byte) 0xd8, 0x01, 0x02, (byte) 0x0d, (byte) 0x0a, (byte) 0x80 };
        List<MultipartBuilder.FilePart> files = new ArrayList<>();
        files.add(new MultipartBuilder.FilePart("view", "view.jpg", "image/jpeg", bin));
        byte[] body = MultipartBuilder.build(boundary, fields, files);
        assertEquals("multipart/form-data; boundary=" + boundary, MultipartBuilder.contentType(boundary));

        // 二进制内容完整包含在 body 中（查找子序列）
        boolean found = false;
        for (int i = 0; i <= body.length - bin.length; i++) {
            boolean eq = true;
            for (int j = 0; j < bin.length; j++) if (body[i + j] != bin[j]) { eq = false; break; }
            if (eq) { found = true; break; }
        }
        assertTrue(found);
        int tailStart = Math.max(0, body.length - (boundary.length() + 8));
        String tail = new String(body, tailStart, body.length - tailStart, StandardCharsets.US_ASCII);
        assertTrue(new String(body, StandardCharsets.ISO_8859_1).contains("name=\"clientId\""));
        assertTrue(tail.contains("--" + boundary + "--"));
    }

    @Test
    public void tileImageValidatorRejectsBadBytesAndPlaceholder() throws Exception {
        // 合成合法 256x256 PNG（含 IHDR 宽高与 IEND 尾）
        byte[] png = new byte[256];
        byte[] sig = { (byte)0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A };
        System.arraycopy(sig, 0, png, 0, 8);
        png[11] = 13; png[12] = 'I'; png[13] = 'H'; png[14] = 'D'; png[15] = 'R';
        png[18] = 1; png[22] = 1; // width/height 大端第 3 字节 = 1 即 0x00000100 = 256
        int n = png.length;
        png[n - 8] = 'I'; png[n - 7] = 'E'; png[n - 6] = 'N'; png[n - 5] = 'D';
        assertTrue(TileImageValidator.isValidTileBytes(png));

        // 1×1 透明占位 PNG（与 NiumaWebViewClient 原占位 base64 完全一致）：必须被拒
        byte[] oneByOne = java.util.Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
        assertFalse(TileImageValidator.isValidTileBytes(oneByOne));

        // 200 状态码返回的 HTML/JSON 错误页、截断 PNG、null/过短、随机字节必须全被拒
        assertFalse(TileImageValidator.isValidTileBytes("<html><body>403 forbidden or quota error page</body></html>".getBytes(StandardCharsets.UTF_8)));
        assertFalse(TileImageValidator.isValidTileBytes("{\"error\":\"Invalid tk or key quota exceeded message\"}".getBytes(StandardCharsets.UTF_8)));
        byte[] truncated = Arrays.copyOf(png, 200); // 去掉 IEND 尾
        assertFalse(TileImageValidator.isValidTileBytes(truncated));
        assertFalse(TileImageValidator.isValidTileBytes(null));
        assertFalse(TileImageValidator.isValidTileBytes(new byte[10]));

        // 合法 JPEG 与 WebP 结构头可过
        byte[] jpg = new byte[128]; jpg[0] = (byte)0xFF; jpg[1] = (byte)0xD8; jpg[126] = (byte)0xFF; jpg[127] = (byte)0xD9;
        assertTrue(TileImageValidator.isValidTileBytes(jpg));
        byte[] webp = new byte[64];
        webp[0] = 'R'; webp[1] = 'I'; webp[2] = 'F'; webp[3] = 'F'; webp[4] = 56;
        webp[8] = 'W'; webp[9] = 'E'; webp[10] = 'B'; webp[11] = 'P';
        assertTrue(TileImageValidator.isValidTileBytes(webp));
    }

    @Test
    public void uiBundleSwitchKeepsCurrentPageAndRetryQueryKeepsBucket() {
        assertEquals("https://localhost/notes.html", UiBundleManager.resolveTargetAfterSwitch("https://localhost/notes.html"));
        assertEquals("https://localhost/map.html?pid=p001", UiBundleManager.resolveTargetAfterSwitch("https://localhost/map.html?pid=p001"));
        assertEquals("https://localhost/map.html", UiBundleManager.resolveTargetAfterSwitch(null));
        assertEquals("https://localhost/map.html", UiBundleManager.resolveTargetAfterSwitch("https://evil.example.com/"));

        // 前端 tdt 重试追加的 _r 参数不影响 TileUrlMatcher 分桶
        assertArrayEquals(new String[]{ "tdt:vec_w", "5", "26", "12" },
            TileUrlMatcher.match("https://localhost/tdt/DataServer?T=vec_w&x=26&y=12&l=5&_r=1"));
    }


    @Test
    public void tilePackPlanRunsUrlsAndSsrfWhitelist() {
        List<long[]> runs = new ArrayList<>();
        runs.add(new long[]{ 10, 5, 100, 103 });
        runs.add(new long[]{ 10, 6, 100, 101 });
        assertEquals(6L, TilePackPlan.countCells(runs));
        assertEquals(0L, TilePackPlan.countCells(null));

        List<String> subs = Arrays.asList("0", "1", "2", "3");
        String tUrl = TilePackPlan.renderUrl("https://rt{s}.map.gtimg.com/realtimerender?z={z}&x={x}&y={yTms}&type=vector&style=0",
            "tencent", subs, 2, 1, 2, 0);
        assertEquals("https://rt0.map.gtimg.com/realtimerender?z=2&x=1&y=1&type=vector&style=0", tUrl);

        String mixed = TilePackPlan.renderUrl("https://x.test/{y}/{yXyz}/{yTms}/{z}/{x}", "tencent", null, 3, 7, 5, 2);
        assertEquals("https://x.test/5/5/2/3/7", mixed);

        assertTrue(TilePackPlan.isAllowedDownloadUrl("https://julyyunna.art/tdt/DataServer?T=vec_w&x=6&y=3&l=3"));
        assertTrue(TilePackPlan.isAllowedDownloadUrl("https://webrd01.is.autonavi.com/appmaptile?z=3&x=6&y=3"));
        assertTrue(TilePackPlan.isAllowedDownloadUrl("https://rt0.map.gtimg.com/realtimerender?z=3&x=6&y=5&type=vector&style=0"));
        assertTrue(TilePackPlan.isAllowedDownloadUrl("https://tile.openstreetmap.de/3/6/3.png"));
        assertFalse(TilePackPlan.isAllowedDownloadUrl("http://julyyunna.art/tdt/DataServer?T=vec_w"));
        assertFalse(TilePackPlan.isAllowedDownloadUrl("https://127.0.0.1/tdt/DataServer"));
        assertFalse(TilePackPlan.isAllowedDownloadUrl("https://169.254.169.254/latest/meta-data"));
        assertFalse(TilePackPlan.isAllowedDownloadUrl("https://evil.example.com/tile.png"));
        assertFalse(TilePackPlan.isAllowedLayerKey("amap:evil"));
        assertTrue(TilePackPlan.isAllowedLayerKey("tdt:cva_w"));
    }

    @Test
    public void offlineTilePolicyMaplibreBudgetAndStatus() {
        long mb = 1024L * 1024L;
        assertEquals(300 * mb, OfflineTilePolicy.ambientBudgetBytes(2048 * mb, 400 * mb, 300 * mb));
        assertEquals(100 * mb, OfflineTilePolicy.ambientBudgetBytes(500 * mb, 400 * mb, 300 * mb));
        assertEquals(0L, OfflineTilePolicy.ambientBudgetBytes(500 * mb, 600 * mb, 300 * mb));
        assertEquals("done", OfflineTilePolicy.completedStatus(100, 100));
        assertEquals("partial", OfflineTilePolicy.completedStatus(99, 100));
        assertEquals("partial", OfflineTilePolicy.completedStatus(0, 0));
        assertTrue(OfflineTilePolicy.isKnownStatus("queued"));
        assertFalse(OfflineTilePolicy.isKnownStatus("bogus"));
    }

    @Test
    public void uploadBatchPolicyContracts() {
        assertEquals(4, UiBundleManager.RUNTIME_NATIVE_API);
        assertTrue(UploadBatchPolicy.isInFlightStatus("preparing"));
        assertTrue(UploadBatchPolicy.isInFlightStatus("pending"));
        assertTrue(UploadBatchPolicy.isInFlightStatus("uploading"));
        assertFalse(UploadBatchPolicy.isInFlightStatus("failed"));
        assertFalse(UploadBatchPolicy.isInFlightStatus("done"));

        // 重试分流：view.jpg 缺失且有 sourceUri 必须重新预处理，绝不直接当 pending 上传
        assertTrue(UploadBatchPolicy.isRetryRecompressNeeded(false, "content://media/external/images/1"));
        assertFalse(UploadBatchPolicy.isRetryRecompressNeeded(true, "content://media/external/images/1"));
        assertFalse(UploadBatchPolicy.isRetryRecompressNeeded(false, ""));

        long day = 24L * 60L * 60L * 1000L;
        assertFalse(UploadBatchPolicy.shouldPruneDone("done", 1000L, 1000L + 2 * day, UploadBatchPolicy.DONE_RETENTION_MS));
        assertTrue(UploadBatchPolicy.shouldPruneDone("done", 1000L, 1000L + 8 * day, UploadBatchPolicy.DONE_RETENTION_MS));
        assertFalse(UploadBatchPolicy.shouldPruneDone("pending", 1000L, 1000L + 30 * day, UploadBatchPolicy.DONE_RETENTION_MS));

        assertTrue(UploadBatchPolicy.matchesBatch("b1", ""));
        assertTrue(UploadBatchPolicy.matchesBatch("b1", "b1"));
        assertFalse(UploadBatchPolicy.matchesBatch("b1", "b2"));
    }
}
