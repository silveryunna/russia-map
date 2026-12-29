package art.julyyunna.niuma;

import android.Manifest;
import android.location.LocationManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * 原生轨迹持续定位桥（@CapacitorPlugin name = "TrackRecorder"）：
 * - 权限别名 location（FINE + COARSE），采用官方 @PermissionCallback 回调；
 * - startRecording 幂等：正在记录时重复调用只返回当前进度不清空轨迹；
 * - stopRecording 同步结束定位监听后完整读出 points（原始观测点 lat/lon/ele/acc/speed/timeMs）交给网页端建 TrackSession。
 */
@CapacitorPlugin(
    name = "TrackRecorder",
    permissions = {
        @Permission(strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, alias = "location")
    }
)
public class TrackRecorderPlugin extends Plugin {

    private boolean hasLocationPermission() {
        PermissionState st = getPermissionState("location");
        return st == PermissionState.GRANTED;
    }

    private JSObject permissionPayload(boolean ok, String code) {
        JSObject out = new JSObject();
        out.put("ok", ok);
        out.put("code", code);
        out.put("permission", getPermissionState("location") != null ? getPermissionState("location").toString() : "denied");
        return out;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject out = TrackRecordingStore.get(getContext()).status();
        out.put("supported", true);
        out.put("permission", hasLocationPermission() ? "granted" : "denied");
        boolean gpsEnabled = false;
        try {
            LocationManager lm = (LocationManager) getContext().getSystemService(android.content.Context.LOCATION_SERVICE);
            gpsEnabled = lm != null && lm.isProviderEnabled(LocationManager.GPS_PROVIDER);
        } catch (Exception ignored) {}
        out.put("gpsEnabled", gpsEnabled);
        call.resolve(out);
    }

    @PluginMethod
    public void requestLocationPermission(PluginCall call) {
        if (hasLocationPermission()) {
            call.resolve(permissionPayload(true, "granted"));
            return;
        }
        requestPermissionForAlias("location", call, "onLocationPermissionResult");
    }

    @PermissionCallback
    private void onLocationPermissionResult(PluginCall call) {
        boolean ok = hasLocationPermission();
        call.resolve(permissionPayload(ok, ok ? "granted" : "permission-denied"));
    }

    @PluginMethod
    public void startRecording(PluginCall call) {
        if (!hasLocationPermission()) {
            JSObject out = permissionPayload(false, "permission-denied");
            out.put("message", "未授予位置权限，无法开始记录（请在系统弹窗或设置中允许精确位置）");
            call.resolve(out);
            return;
        }
        Integer minMsRaw = call.getInt("minIntervalMs", 3000);
        Double minDistRaw = call.getDouble("minDistanceM", 3.0d);
        int minMs = Math.max(1000, Math.min(30000, minMsRaw != null ? minMsRaw : 3000));
        float minDistM = (float) Math.max(0d, Math.min(100d, minDistRaw != null ? minDistRaw : 3d));

        TrackRecordingStore store = TrackRecordingStore.get(getContext());
        // 幂等恢复：若上次异常退出后 recording 标记仍为 true，保持原会话继续记录而非清空
        if (!store.isRecording()) store.startSession(System.currentTimeMillis());
        TrackRecordingService.requestStart(getContext(), minMs, minDistM);

        JSObject out = store.status();
        out.put("ok", true);
        out.put("supported", true);
        call.resolve(out);
    }

    @PluginMethod
    public void stopRecording(PluginCall call) {
        TrackRecordingStore store = TrackRecordingStore.get(getContext());
        JSObject before = store.status();
        long startedAtMs = before.optLong("startedAtMs", 0L);
        long stoppedAtMs = System.currentTimeMillis();

        TrackRecordingService.requestStop(getContext());
        store.stopSession(false, stoppedAtMs);

        JSArray points = store.readPoints();
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("startedAtMs", startedAtMs);
        out.put("stoppedAtMs", stoppedAtMs);
        out.put("pointCount", points.length());
        out.put("points", points);
        call.resolve(out);
    }

    @PluginMethod
    public void cancelRecording(PluginCall call) {
        TrackRecordingService.requestStop(getContext());
        TrackRecordingStore.get(getContext()).stopSession(true, System.currentTimeMillis());
        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
    }
}
