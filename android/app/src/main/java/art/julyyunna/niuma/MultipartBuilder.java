package art.julyyunna.niuma;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

/** 标准 multipart/form-data 请求体拼装（纯 JDK，流式 ByteArrayOutputStream 单任务几 MB 安全，可在 JVM 单测） */
public final class MultipartBuilder {
    private static final String CRLF = "\r\n";

    public static final class Field {
        public final String name;
        public final String value;
        public Field(String name, String value) { this.name = name; this.value = value; }
    }

    public static final class FilePart {
        public final String name;
        public final String filename;
        public final String mime;
        public final byte[] bytes;
        public FilePart(String name, String filename, String mime, byte[] bytes) {
            this.name = name; this.filename = filename; this.mime = mime; this.bytes = bytes;
        }
    }

    private MultipartBuilder() {}

    public static String contentType(String boundary) {
        return "multipart/form-data; boundary=" + boundary;
    }

    public static byte[] build(String boundary, List<Field> fields, List<FilePart> files) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (fields != null) {
            for (Field f : fields) {
                if (f == null || f.value == null) continue;
                String name = sanitizeToken(f.name);
                writeAscii(out, "--" + boundary + CRLF);
                writeAscii(out, "Content-Disposition: form-data; name=\"" + name + "\"" + CRLF + CRLF);
                out.write(f.value.getBytes(StandardCharsets.UTF_8));
                writeAscii(out, CRLF);
            }
        }
        if (files != null) {
            for (FilePart p : files) {
                if (p == null || p.bytes == null) continue;
                String name = sanitizeToken(p.name);
                String fileName = sanitizeToken(p.filename == null || p.filename.isEmpty() ? "photo.jpg" : p.filename);
                String mime = (p.mime == null || p.mime.isEmpty()) ? "image/jpeg" : p.mime.replace("\r", "").replace("\n", "").replace("\"", "");
                writeAscii(out, "--" + boundary + CRLF);
                writeAscii(out, "Content-Disposition: form-data; name=\"" + name + "\"; filename=\"" + fileName + "\"" + CRLF);
                writeAscii(out, "Content-Type: " + mime + CRLF + CRLF);
                out.write(p.bytes);
                writeAscii(out, CRLF);
            }
        }
        writeAscii(out, "--" + boundary + "--" + CRLF);
        return out.toByteArray();
    }

    private static String sanitizeToken(String s) {
        return (s == null ? "" : s).replace("\r", "").replace("\n", "").replace("\"", "");
    }

    private static void writeAscii(ByteArrayOutputStream out, String s) throws IOException {
        out.write(s.getBytes(StandardCharsets.UTF_8));
    }
}
