package art.julyyunna.niuma;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Collection;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 界面更新包 ZIP 安全解压与逐文件 SHA-256 校验（纯 JDK 实现，可在 JVM 单元测试直接运行）。
 * 安全防线：
 *  1) Zip Slip 路径穿越拦截（禁绝对路径、盘符、.. 越界，canonicalPath 必须在目标目录内）；
 *  2) 解压总字节上限（防 zip bomb 撑爆存储）；
 *  3) 解压后逐文件 SHA-256 与字节数核对 + 禁止存在清单外夹带文件 + 必含入口文件检查。
 */
public final class ZipBundleVerifier {
    private static final long MAX_ENTRY_BYTES = 80L * 1024 * 1024; // 单文件 80MB
    private static final long MAX_TOTAL_BYTES = 300L * 1024 * 1024; // 总解压 300MB
    public static final String MANIFEST_NAME = "bundle-manifest.json";

    private ZipBundleVerifier() {}

    public static void unzipSafely(InputStream zipIn, File destDir) throws IOException {
        if (destDir.exists()) deleteRecursive(destDir);
        if (!destDir.mkdirs() && !destDir.isDirectory()) throw new IOException("无法创建解压目标目录");
        String rootCanon = destDir.getCanonicalPath();
        long totalBytes = 0;
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(zipIn))) {
            ZipEntry entry;
            byte[] buf = new byte[64 * 1024];
            while ((entry = zis.getNextEntry()) != null) {
                String name = entry.getName();
                validateRelativePath(name);
                File out = new File(destDir, name);
                String canon = out.getCanonicalPath();
                if (!canon.startsWith(rootCanon + File.separator)) {
                    throw new IOException("检测到 ZIP 路径穿越，已拒绝解压：" + name);
                }
                if (entry.isDirectory()) {
                    out.mkdirs();
                } else {
                    File parent = out.getParentFile();
                    if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
                        throw new IOException("无法创建子目录：" + parent.getName());
                    }
                    long entryBytes = 0;
                    try (OutputStream fos = new FileOutputStream(out)) {
                        int n;
                        while ((n = zis.read(buf)) != -1) {
                            entryBytes += n;
                            totalBytes += n;
                            if (entryBytes > MAX_ENTRY_BYTES) throw new IOException("ZIP 内单文件超过大小上限：" + name);
                            if (totalBytes > MAX_TOTAL_BYTES) throw new IOException("ZIP 解压总大小超过上限");
                            fos.write(buf, 0, n);
                        }
                    }
                }
                zis.closeEntry();
            }
        } catch (IOException | RuntimeException e) {
            deleteRecursive(destDir);
            throw e;
        }
    }

    public static void validateRelativePath(String name) throws IOException {
        if (name == null || name.isEmpty()) throw new IOException("ZIP 内存在空文件名");
        String n = name.replace('\\', '/');
        if (n.startsWith("/") || n.contains(":")) throw new IOException("ZIP 内存在绝对路径或盘符：" + name);
        String[] segs = n.split("/");
        for (String s : segs) {
            if (s.equals("..")) throw new IOException("ZIP 内存在 .. 路径段：" + name);
        }
        if (n.startsWith("../") || n.endsWith("/..")) throw new IOException("ZIP 路径越界：" + name);
    }

    public static String sha256Hex(InputStream in) throws IOException {
        MessageDigest md;
        try {
            md = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IOException("SHA-256 不可用", e);
        }
        try (InputStream input = in) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = input.read(buf)) != -1) md.update(buf, 0, n);
        }
        byte[] digest = md.digest();
        StringBuilder sb = new StringBuilder(64);
        for (byte b : digest) sb.append(String.format("%02x", b & 0xff));
        return sb.toString();
    }

    public static String sha256File(File f) throws IOException {
        return sha256Hex(new BufferedInputStream(new FileInputStream(f)));
    }

    public static String sha256Bytes(byte[] bytes) throws IOException {
        return sha256Hex(new java.io.ByteArrayInputStream(bytes));
    }

    /**
     * 校验解压目录：清单内每个文件存在且大小/sha256 匹配；必含 requiredFiles；
     * 除清单文件与 MANIFEST_NAME 外不得有任何其它文件（防夹带恶意脚本）；解压结果完整返回 true。
     */
    public static void verifyDirectory(File rootDir, Map<String, String> expectedSha, Map<String, Long> expectedSize,
                                       Collection<String> requiredFiles) throws IOException {
        if (!rootDir.isDirectory()) throw new IOException("更新包目录不存在");
        for (String req : requiredFiles) {
            if (!expectedSha.containsKey(req)) throw new IOException("更新包清单缺少入口文件：" + req);
            File f = new File(rootDir, req);
            if (!f.isFile()) throw new IOException("更新包缺少必需入口文件：" + req);
        }
        for (Map.Entry<String, String> e : expectedSha.entrySet()) {
            String rel = e.getKey();
            validateRelativePath(rel);
            File f = new File(rootDir, rel);
            if (!f.isFile()) throw new IOException("更新包缺少文件：" + rel);
            Long size = expectedSize != null ? expectedSize.get(rel) : null;
            if (size != null && f.length() != size) throw new IOException("文件大小与清单不符：" + rel);
            String actual = sha256File(f);
            if (!actual.equalsIgnoreCase(e.getValue())) throw new IOException("文件 SHA-256 校验失败：" + rel);
        }
        Set<String> expectedPaths = new HashSet<>(expectedSha.keySet());
        expectedPaths.add(MANIFEST_NAME);
        Set<String> actualPaths = new HashSet<>();
        collectFiles(rootDir, rootDir, actualPaths);
        for (String actual : actualPaths) {
            if (!expectedPaths.contains(actual)) throw new IOException("更新包含清单外文件，拒绝安装：" + actual);
        }
    }

    private static void collectFiles(File root, File cur, Set<String> out) {
        File[] children = cur.listFiles();
        if (children == null) return;
        String prefix = root.getAbsolutePath();
        for (File c : children) {
            if (c.isDirectory()) collectFiles(root, c, out);
            else out.add(c.getAbsolutePath().substring(prefix.length() + 1).replace(File.separatorChar, '/'));
        }
    }

    public static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteRecursive(k);
        try { f.delete(); } catch (Exception ignored) { }
    }
}
