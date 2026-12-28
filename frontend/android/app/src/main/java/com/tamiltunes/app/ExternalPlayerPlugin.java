package com.tamiltunes.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Detects installed ReVanced / YouTube / YouTube Music apps (without root) and
 * opens verified YouTube video URLs via safe Android VIEW intents.
 */
@CapacitorPlugin(name = "ExternalPlayer")
public class ExternalPlayerPlugin extends Plugin {

    private static final Pattern VIDEO_ID_RE = Pattern.compile("^[A-Za-z0-9_-]{11}$");

    private static final class PlayerSpec {
        final String id;
        final String label;
        final String[] packages;
        final boolean isMusic;

        PlayerSpec(String id, String label, String[] packages, boolean isMusic) {
            this.id = id;
            this.label = label;
            this.packages = packages;
            this.isMusic = isMusic;
        }
    }

    private static final Map<String, PlayerSpec> PLAYERS = new LinkedHashMap<>();
    static {
        PLAYERS.put("revanced_youtube", new PlayerSpec(
            "revanced_youtube",
            "ReVanced YouTube",
            new String[] {
                "app.revanced.android.youtube",
                "app.rvx.android.youtube",
                "app.morphe.android.youtube",
                "com.vanced.android.youtube"
            },
            false
        ));
        PLAYERS.put("revanced_yt_music", new PlayerSpec(
            "revanced_yt_music",
            "ReVanced YouTube Music",
            new String[] {
                "app.revanced.android.apps.youtube.music",
                "app.rvx.android.apps.youtube.music",
                "app.morphe.android.apps.youtube.music"
            },
            true
        ));
        PLAYERS.put("standard_youtube", new PlayerSpec(
            "standard_youtube",
            "Standard YouTube",
            new String[] { "com.google.android.youtube" },
            false
        ));
        PLAYERS.put("standard_yt_music", new PlayerSpec(
            "standard_yt_music",
            "Standard YouTube Music",
            new String[] { "com.google.android.apps.youtube.music" },
            true
        ));
    }

    private String findInstalledPackage(String[] candidates, boolean isMusic) {
        PackageManager pm = getContext().getPackageManager();
        String probeUrl = isMusic
            ? "https://music.youtube.com/watch?v=dQw4w9WgXcQ"
            : "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
        for (String pkg : candidates) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0));
                } else {
                    pm.getPackageInfo(pkg, 0);
                }
                Intent probe = new Intent(Intent.ACTION_VIEW, Uri.parse(probeUrl));
                probe.setPackage(pkg);
                if (probe.resolveActivity(pm) != null) {
                    return pkg;
                }
            } catch (PackageManager.NameNotFoundException ignored) {
                // Not installed
            } catch (Exception ignored) {
                // Package visibility or query error
            }
        }
        return null;
    }

    @PluginMethod
    public void getInstalledPlayers(PluginCall call) {
        JSArray arr = new JSArray();
        for (PlayerSpec spec : PLAYERS.values()) {
            String installedPkg = findInstalledPackage(spec.packages, spec.isMusic);
            JSObject item = new JSObject();
            item.put("id", spec.id);
            item.put("label", spec.label);
            item.put("installed", installedPkg != null);
            item.put("packageName", installedPkg != null ? installedPkg : "");
            arr.put(item);
        }
        JSObject ret = new JSObject();
        ret.put("players", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void openVideo(PluginCall call) {
        String videoId = call.getString("videoId", "").trim();
        if (!VIDEO_ID_RE.matcher(videoId).matches()) {
            call.reject("Invalid YouTube video ID.", "INVALID_VIDEO_ID");
            return;
        }

        String preferredId = call.getString("playerId", "revanced_youtube");
        boolean allowFallback = call.getBoolean("allowFallback", true);

        PlayerSpec chosen = PLAYERS.get(preferredId);
        if (chosen == null) {
            chosen = PLAYERS.get("revanced_youtube");
        }

        String targetPkg = findInstalledPackage(chosen.packages, chosen.isMusic);
        PlayerSpec activeSpec = chosen;

        if (targetPkg == null && allowFallback) {
            PlayerSpec fallbackSpec = chosen.isMusic
                ? PLAYERS.get("standard_yt_music")
                : PLAYERS.get("standard_youtube");
            if (fallbackSpec != null) {
                String fbPkg = findInstalledPackage(fallbackSpec.packages, fallbackSpec.isMusic);
                if (fbPkg == null && chosen.isMusic) {
                    fallbackSpec = PLAYERS.get("standard_youtube");
                    fbPkg = findInstalledPackage(fallbackSpec.packages, fallbackSpec.isMusic);
                }
                if (fbPkg != null) {
                    targetPkg = fbPkg;
                    activeSpec = fallbackSpec;
                }
            }
        }

        if (targetPkg == null) {
            call.reject(
                "No supported YouTube or ReVanced app is installed on this device.",
                "PLAYER_NOT_INSTALLED"
            );
            return;
        }

        String watchUrl = activeSpec.isMusic
            ? "https://music.youtube.com/watch?v=" + videoId
            : "https://www.youtube.com/watch?v=" + videoId;

        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(watchUrl));
        intent.setPackage(targetPkg);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

        try {
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            ret.put("playerId", activeSpec.id);
            ret.put("label", activeSpec.label);
            ret.put("packageName", targetPkg);
            ret.put("url", watchUrl);
            call.resolve(ret);
        } catch (ActivityNotFoundException e) {
            call.reject(
                "Could not open " + activeSpec.label + ". Check that the app is enabled.",
                "ACTIVITY_NOT_FOUND"
            );
        } catch (SecurityException e) {
            call.reject(
                "Permission denied while opening " + activeSpec.label + ".",
                "ACTIVITY_NOT_FOUND"
            );
        }
    }
}
