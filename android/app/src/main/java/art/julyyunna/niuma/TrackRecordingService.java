package art.julyyunna.niuma;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.ActivityCompat;

/**
 * 持续定位前台服务：只负责 LocationManager 监听与前台通知生命周期，数据全部落入 TrackRecordingStore。
 * 用 AOSP LocationManager（GPS + NETWORK）而非 Google Play Services，无 GMS 的境外机型同样可用。
 * 切后台/锁屏继续记录（前台服务 location 类型）；用户主动停止才关闭监听并结束通知。
 */
public class TrackRecordingService extends Service implements LocationListener {
    public static final String ACTION_START = "art.julyyunna.niuma.track.START";
    public static final String ACTION_STOP = "art.julyyunna.niuma.track.STOP";
    private static final String CHANNEL_ID = "niuma_track_recording";
    private static final int NOTIF_ID = 42071;

    private static volatile TrackRecordingService activeInstance;

    private LocationManager locationManager;
    private HandlerThread workerThread;
    private Looper workerLooper;
    private Handler workerHandler;
    private boolean listening = false;

    public static void requestStart(Context ctx, int minIntervalMs, float minDistanceM) {
        Intent i = new Intent(ctx, TrackRecordingService.class);
        i.setAction(ACTION_START);
        i.putExtra("minIntervalMs", minIntervalMs);
        i.putExtra("minDistanceM", minDistanceM);
        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i); else ctx.startService(i);
    }

    public static void requestStop(Context ctx) {
        TrackRecordingService inst = activeInstance;
        if (inst != null) inst.stopEverything();
        try { ctx.stopService(new Intent(ctx, TrackRecordingService.class)); } catch (Exception ignored) {}
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        ensureChannel();
        workerThread = new HandlerThread("niuma-track-gps");
        workerThread.start();
        workerLooper = workerThread.getLooper();
        workerHandler = new Handler(workerLooper);
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "跑步轨迹记录", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("持续定位记录期间的常驻状态通知");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
    }

    private Notification buildNotification(String text) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, openIntent, flags);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL_ID) : new Notification.Builder(this);
        return b.setContentTitle("正在记录跑步轨迹")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentIntent(pi)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build();
    }

    private void enterForeground(String text) {
        Notification n = buildNotification(text);
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        else startForeground(NOTIF_ID, n);
    }

    private boolean hasFineLocation() {
        return ActivityCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ActivityCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @SuppressLint("MissingPermission")
    private void startListening(long minIntervalMs, float minDistanceM) {
        if (listening || locationManager == null || !hasFineLocation()) return;
        try {
            locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, minIntervalMs, minDistanceM, this, workerLooper);
            try {
                if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                    locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, minIntervalMs, minDistanceM, this, workerLooper);
                }
            } catch (Exception ignored) { /* 部分设备关闭网络定位只保留 GPS */ }
            listening = true;
        } catch (Exception ignored) { listening = false; }
    }

    private void stopListening() {
        if (locationManager != null) {
            try { locationManager.removeUpdates(this); } catch (Exception ignored) {}
        }
        listening = false;
    }

    public void stopEverything() {
        stopListening();
        try {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        final String action = intent != null ? intent.getAction() : null;
        TrackRecordingStore store = TrackRecordingStore.get(this);
        if (ACTION_STOP.equals(action)) {
            stopEverything();
            return START_NOT_STICKY;
        }
        long minIntervalMs = intent != null ? intent.getLongExtra("minIntervalMs", 3000L) : 3000L;
        float minDistanceM = intent != null ? intent.getFloatExtra("minDistanceM", 3f) : 3f;
        // 进程被杀 sticky 重启时若磁盘标记仍在记录则恢复前台与监听；若无记录则直接收尾
        if (!store.isRecording() && action == null) {
            stopEverything();
            return START_NOT_STICKY;
        }
        if (!hasFineLocation()) {
            store.stopSession(false, System.currentTimeMillis());
            stopEverything();
            return START_NOT_STICKY;
        }
        enterForeground("正在获取定位…");
        startListening(minIntervalMs, minDistanceM);
        return START_STICKY;
    }

    @Override
    public void onLocationChanged(Location location) {
        TrackRecordingStore store = TrackRecordingStore.get(this);
        if (!store.isRecording()) return;
        store.appendFix(location, System.currentTimeMillis());
        int n = store.status().optInt("pointCount", 0);
        if (n % 10 == 0) {
            double km = store.status().optDouble("distanceM", 0d) / 1000.0;
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, buildNotification(String.format(java.util.Locale.US, "已记录 %d 点 · %.2f km（点击返回）", n, km)));
        }
    }

    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) {}
    @Override @SuppressWarnings("deprecation") public void onStatusChanged(String provider, int status, android.os.Bundle extras) {}
    @Override public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        stopListening();
        if (workerThread != null) workerThread.quitSafely();
        if (activeInstance == this) activeInstance = null;
        super.onDestroy();
    }
}
