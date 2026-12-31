package com.tamiltunes.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.StatFs;
import android.provider.Settings;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.security.MessageDigest;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * In-app update for the Android app (the only code in the app that downloads a file, and the only file it ever stores).
 *  - fetchText: reads version.json from this repository's GitHub Releases.
 *  - download:  saves the release APK in the app's private CACHE folder, checks its SHA-256, deletes it when the hash is wrong.
 *  - install:   hands the file to Android's package installer through the FileProvider.
 * Only https://github.com/<REPO>/releases/... is accepted as a start address and every redirect hop must be https on a GitHub host.
 * No credential, no external storage, no other host. The same rules are in src/lib/appUpdate.js (a test keeps the two in step).
 * Error codes (the second argument of reject) are the ones listed in updateErrorMessage() in appUpdate.js.
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    static final String REPO = "Deepak-G-T/tamiltunes";
    static final String EXPECTED_PACKAGE = "com.tamiltunes.app";
    static final String[] HOSTS = {"github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"};
    private static final int MAX_REDIRECTS = 5;
    private static final long MAX_TEXT_BYTES = 64 * 1024;
    private static final long MAX_APK_BYTES = 200L * 1024 * 1024;
    private static final String DIR_NAME = "updates";
    private static final String APK_NAME = "TamilTunes-update.apk";
    private static final String PART_NAME = "TamilTunes-update.apk.part";
    private static final String UPDATE_CHANNEL_ID = "tamiltunes_updates";
    private static final int UPDATE_NOTIFICATION_ID = 41083;
    private static final String PREFS_NAME = "tamiltunes_update_prefs";
    private static final String PREF_LAST_NOTIFIED_CODE = "last_notified_version_code";
    static final String EXTRA_OPEN_UPDATE_SHEET = "open_update_sheet";

    private volatile boolean cancelled = false;
    private final AtomicBoolean downloading = new AtomicBoolean(false);

    /** Thrown with one of the error codes. */
    private static final class UpdateException extends Exception {
        UpdateException(String code) { super(code); }
    }

    // ---------------------------------------------------------------- rules

    private static boolean isAllowedStart(String url) {
        try {
            URL u = new URL(url);
            return "https".equals(u.getProtocol()) && "github.com".equals(u.getHost()) && u.getPort() == -1
                    && u.getUserInfo() == null && u.getPath().startsWith("/" + REPO + "/releases/");
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isAllowedHop(URL u) {
        if (!"https".equals(u.getProtocol()) || u.getPort() != -1 || u.getUserInfo() != null) return false;
        String host = u.getHost().toLowerCase();
        for (String h : HOSTS) { if (h.equals(host)) return true; }
        return false;
    }

    private File updatesDir() {
        File dir = new File(getContext().getCacheDir(), DIR_NAME);
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /** Opens the address, following redirects by hand so that every hop is checked. */
    private HttpURLConnection open(String start) throws IOException, UpdateException {
        if (!isAllowedStart(start)) throw new UpdateException("not_allowed");
        String url = start;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            URL u = new URL(url);
            if (!isAllowedHop(u)) throw new UpdateException("not_allowed");
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "TamilTunes-app-updater");
            c.setRequestProperty("Accept", "application/octet-stream, application/json, */*");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null || loc.isEmpty()) throw new UpdateException("failed");
                url = new URL(u, loc).toString();
                continue;
            }
            if (code == 403 || code == 429) { c.disconnect(); throw new UpdateException("rate_limited"); }
            if (code == 404) { c.disconnect(); throw new UpdateException("no_release"); }
            if (code < 200 || code >= 300) { c.disconnect(); throw new UpdateException("failed"); }
            return c;
        }
        throw new UpdateException("failed");
    }

    private static String codeOf(Exception e) {
        if (e instanceof UpdateException) return e.getMessage();
        if (e instanceof UnknownHostException || e instanceof SocketTimeoutException) return "offline";
        String m = String.valueOf(e.getMessage());
        if (m.contains("ENOSPC") || m.toLowerCase().contains("no space left")) return "low_storage";
        if (e instanceof java.net.ConnectException || e instanceof java.net.NoRouteToHostException) return "offline";
        return "failed";
    }

    private static String hex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    // -------------------------------------------------------------- methods

    @PluginMethod
    public void getInstalled(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long code = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
            JSObject ret = new JSObject();
            ret.put("versionName", pi.versionName == null ? "" : pi.versionName);
            ret.put("versionCode", code);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("failed", "failed");
        }
    }

    @PluginMethod
    public void fetchText(PluginCall call) {
        String url = call.getString("url");
        if (url == null) { call.reject("not_allowed", "not_allowed"); return; }
        HttpURLConnection c = null;
        try {
            c = open(url);
            InputStream in = c.getInputStream();
            byte[] buf = new byte[4096];
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_TEXT_BYTES) throw new UpdateException("failed");
            }
            in.close();
            JSObject ret = new JSObject();
            ret.put("text", out.toString("UTF-8"));
            call.resolve(ret);
        } catch (Exception e) {
            String code = codeOf(e);
            call.reject(code, code);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    @PluginMethod
    public void download(PluginCall call) {
        final String url = call.getString("url");
        final String expected = call.getString("sha256") == null ? "" : call.getString("sha256").toLowerCase();
        final long expectedSize = call.getLong("size") == null ? 0L : call.getLong("size");
        if (url == null || !expected.matches("[0-9a-f]{64}")) { call.reject("not_allowed", "not_allowed"); return; }
        if (!downloading.compareAndSet(false, true)) { call.reject("busy", "busy"); return; }
        cancelled = false;
        File dir = updatesDir();
        File part = new File(dir, PART_NAME);
        File apk = new File(dir, APK_NAME);
        part.delete();
        apk.delete();
        HttpURLConnection c = null;
        try {
            if (expectedSize > 0) {
                StatFs fs = new StatFs(dir.getPath());
                if (fs.getAvailableBytes() < expectedSize * 2) throw new UpdateException("low_storage");
            }
            c = open(url);
            long total = c.getContentLengthLong();
            if (total > MAX_APK_BYTES || expectedSize > MAX_APK_BYTES) throw new UpdateException("failed");
            if (total <= 0) total = expectedSize;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            InputStream in = c.getInputStream();
            OutputStream out = new FileOutputStream(part);
            byte[] buf = new byte[16 * 1024];
            long received = 0;
            long lastEmit = 0;
            int n;
            try {
                while ((n = in.read(buf)) > 0) {
                    if (cancelled) throw new UpdateException("cancelled");
                    out.write(buf, 0, n);
                    md.update(buf, 0, n);
                    received += n;
                    if (received > MAX_APK_BYTES) throw new UpdateException("failed");
                    long now = System.currentTimeMillis();
                    if (now - lastEmit > 100) {
                        lastEmit = now;
                        JSObject p = new JSObject();
                        p.put("received", received);
                        p.put("total", total);
                        p.put("phase", "downloading");
                        notifyListeners("progress", p);
                    }
                }
            } finally {
                out.close();
                in.close();
            }
            JSObject verifying = new JSObject();
            verifying.put("received", received);
            verifying.put("total", total);
            verifying.put("phase", "verifying");
            notifyListeners("progress", verifying);
            String actual = hex(md.digest());
            if (!actual.equals(expected)) throw new UpdateException("hash_mismatch");
            if (!part.renameTo(apk)) throw new UpdateException("failed");
            JSObject done = new JSObject();
            done.put("received", received);
            done.put("total", total);
            done.put("phase", "verified");
            notifyListeners("progress", done);
            JSObject ret = new JSObject();
            ret.put("bytes", received);
            ret.put("sha256", actual);
            call.resolve(ret);
        } catch (Exception e) {
            part.delete();
            apk.delete();
            String code = codeOf(e);
            call.reject(code, code);
        } finally {
            if (c != null) c.disconnect();
            downloading.set(false);
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled = true;
        call.resolve();
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        boolean ok = Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
        JSObject ret = new JSObject();
        ret.put("allowed", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("failed", "failed");
        }
    }

    private static String[] extractSignerDigests(PackageInfo pi) throws Exception {
        if (pi == null) return new String[0];
        Signature[] sigs = null;
        if (Build.VERSION.SDK_INT >= 28 && pi.signingInfo != null) {
            SigningInfo si = pi.signingInfo;
            sigs = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
        } else {
            sigs = pi.signatures;
        }
        if (sigs == null || sigs.length == 0) return new String[0];
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        String[] out = new String[sigs.length];
        for (int i = 0; i < sigs.length; i++) {
            md.reset();
            out[i] = hex(md.digest(sigs[i].toByteArray()));
        }
        return out;
    }

    private static boolean hasCommonSigner(String[] a, String[] b) {
        if (a.length == 0 || b.length == 0) return false;
        for (String x : a) {
            for (String y : b) {
                if (x.equals(y)) return true;
            }
        }
        return false;
    }

    private void verifyApkBeforeInstall(Context ctx, File apk) throws Exception {
        PackageManager pm = ctx.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;

        PackageInfo installed = pm.getPackageInfo(ctx.getPackageName(), flags);
        PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (archive == null) throw new UpdateException("invalid_apk");

        if (archive.packageName == null || !EXPECTED_PACKAGE.equals(archive.packageName)) {
            throw new UpdateException("wrong_package");
        }

        long installedCode = Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : installed.versionCode;
        long archiveCode = Build.VERSION.SDK_INT >= 28 ? archive.getLongVersionCode() : archive.versionCode;
        if (archiveCode <= installedCode) {
            throw new UpdateException("downgrade");
        }

        String[] installedSigners = extractSignerDigests(installed);
        String[] archiveSigners = extractSignerDigests(archive);
        if (installedSigners.length == 0 || archiveSigners.length == 0 || !hasCommonSigner(installedSigners, archiveSigners)) {
            throw new UpdateException("signature_mismatch");
        }
    }

    @PluginMethod
    public void install(PluginCall call) {
        File apk = new File(updatesDir(), APK_NAME);
        try {
            if (!apk.isFile()) throw new UpdateException("failed");
            if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) throw new UpdateException("need_permission");
            verifyApkBeforeInstall(getContext(), apk);
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            String code = codeOf(e);
            if ("invalid_apk".equals(code) || "wrong_package".equals(code) || "downgrade".equals(code) || "signature_mismatch".equals(code)) {
                apk.delete();
            }
            call.reject(code, code);
        }
    }

    /** Deletes a downloaded update (after installing, after a failure, when the person says Later, and at every start). */
    @PluginMethod
    public void cleanup(PluginCall call) {
        File dir = new File(getContext().getCacheDir(), DIR_NAME);
        File[] files = dir.listFiles();
        if (files != null) { for (File f : files) f.delete(); }
        call.resolve();
    }

    private void ensureUpdateChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(UPDATE_CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(
                UPDATE_CHANNEL_ID,
                "App updates",
                NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Quiet notifications when a new TamilTune version is available.");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    @PluginMethod
    public void notifyUpdate(PluginCall call) {
        try {
            Context ctx = getContext();
            String versionName = call.getString("versionName", "");
            long versionCode = call.getLong("versionCode") == null ? 0L : call.getLong("versionCode");
            boolean mandatory = Boolean.TRUE.equals(call.getBoolean("mandatory", false));
            JSObject ret = new JSObject();

            if (versionName == null || versionName.isEmpty() || versionCode <= 0) {
                ret.put("shown", false);
                ret.put("reason", "invalid_version");
                call.resolve(ret);
                return;
            }
            if (Build.VERSION.SDK_INT >= 33 &&
                    ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                ret.put("shown", false);
                ret.put("reason", "permission_denied");
                call.resolve(ret);
                return;
            }
            if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) {
                ret.put("shown", false);
                ret.put("reason", "permission_denied");
                call.resolve(ret);
                return;
            }

            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long lastNotified = prefs.getLong(PREF_LAST_NOTIFIED_CODE, 0L);
            if (lastNotified >= versionCode) {
                ret.put("shown", false);
                ret.put("reason", "already_notified");
                call.resolve(ret);
                return;
            }

            ensureUpdateChannel(ctx);
            Intent launch = new Intent(ctx, MainActivity.class);
            launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            launch.putExtra(EXTRA_OPEN_UPDATE_SHEET, true);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(ctx, UPDATE_NOTIFICATION_ID, launch, piFlags);

            String title = mandatory
                    ? "TamilTune " + versionName + " required"
                    : "TamilTune " + versionName + " available";
            String body = "Tap to review release notes and update safely.";
            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, UPDATE_CHANNEL_ID)
                    .setSmallIcon(ctx.getApplicationInfo().icon)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setAutoCancel(true)
                    .setOnlyAlertOnce(true)
                    .setSilent(true)
                    .setPriority(NotificationCompat.PRIORITY_LOW)
                    .setContentIntent(pi);

            NotificationManagerCompat.from(ctx).notify(UPDATE_NOTIFICATION_ID, builder.build());
            prefs.edit().putLong(PREF_LAST_NOTIFIED_CODE, versionCode).apply();
            ret.put("shown", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("shown", false);
            ret.put("reason", "failed");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void consumePendingUpdateOpen(PluginCall call) {
        boolean shouldOpen = false;
        if (getActivity() != null && getActivity().getIntent() != null) {
            Intent intent = getActivity().getIntent();
            if (intent.getBooleanExtra(EXTRA_OPEN_UPDATE_SHEET, false)) {
                shouldOpen = true;
                intent.removeExtra(EXTRA_OPEN_UPDATE_SHEET);
            }
        }
        JSObject ret = new JSObject();
        ret.put("open", shouldOpen);
        call.resolve(ret);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null && intent.getBooleanExtra(EXTRA_OPEN_UPDATE_SHEET, false)) {
            intent.removeExtra(EXTRA_OPEN_UPDATE_SHEET);
            JSObject data = new JSObject();
            data.put("open", true);
            notifyListeners("openUpdateSheet", data);
        }
    }
}
