package fr.aimmo.agent;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.app.UiModeManager;
import android.os.Build;
import androidx.core.view.WindowCompat;
import androidx.core.content.ContextCompat;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.Arrays;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Ouvre la vraie WebView Android. Aucun accès ni donnée de l'API n'est nécessaire. */
@RunWith(AndroidJUnit4.class)
public class NativeLaunchTest {
    @Test
    public void bundledApplicationOpensWithoutAccess() throws Exception {
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        Context context = instrumentation.getTargetContext();
        assertEquals("fr.aimmo.agent", context.getPackageName());
        int cameraBefore = ContextCompat.checkSelfPermission(context, android.Manifest.permission.CAMERA);
        Intent intent = new Intent(context, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        MainActivity activity = (MainActivity) instrumentation.startActivitySync(intent);
        try {
            boolean ready = false;
            for (int attempt = 0; attempt < 30 && !ready; attempt++) {
                var latch = new CountDownLatch(1);
                var value = new AtomicReference<String>();
                instrumentation.runOnMainSync(() -> activity.getBridge().getWebView().evaluateJavascript(
                    "location.host === 'localhost' && !!document.getElementById('connexion') && getComputedStyle(document.getElementById('connexion')).display !== 'none'",
                    result -> { value.set(result); latch.countDown(); }
                ));
                assertTrue("La WebView doit répondre", latch.await(2, TimeUnit.SECONDS));
                ready = "true".equals(value.get());
                if (!ready) Thread.sleep(200);
            }
            assertTrue("La coquille embarquée doit ouvrir la connexion", ready);
            var permissions = context.getPackageManager().getPackageInfo(context.getPackageName(), PackageManager.GET_PERMISSIONS).requestedPermissions;
            assertTrue("Le binaire déclare la caméra nécessaire au Studio", Arrays.asList(permissions).contains(android.Manifest.permission.CAMERA));
            assertEquals("L’ouverture ne change pas la permission caméra", cameraBefore, ContextCompat.checkSelfPermission(context, android.Manifest.permission.CAMERA));
        } finally {
            instrumentation.runOnMainSync(activity::finish);
        }
    }

    @Test
    public void statusBarGlyphsRemainReadableInBothThemes() throws Exception {
        Assume.assumeTrue(Build.VERSION.SDK_INT >= 31);
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        var context = instrumentation.getTargetContext();
        var mode = context.getSystemService(UiModeManager.class);
        int previous = mode.getApplicationNightMode();
        try {
            for (int theme : new int[] { UiModeManager.MODE_NIGHT_NO, UiModeManager.MODE_NIGHT_YES }) {
                mode.setApplicationNightMode(theme);
                Intent intent = new Intent(context, MainActivity.class);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                MainActivity activity = (MainActivity) instrumentation.startActivitySync(intent);
                try {
                    boolean ready = false;
                    for (int attempt = 0; attempt < 30 && !ready; attempt++) {
                        var latch = new CountDownLatch(1);
                        var value = new AtomicReference<String>();
                        instrumentation.runOnMainSync(() -> activity.getBridge().getWebView().evaluateJavascript(
                            "!!document.getElementById('connexion') && getComputedStyle(document.getElementById('connexion')).display !== 'none'",
                            result -> { value.set(result); latch.countDown(); }
                        ));
                        assertTrue(latch.await(2, TimeUnit.SECONDS));
                        ready = "true".equals(value.get());
                        if (!ready) Thread.sleep(200);
                    }
                    assertTrue(ready);
                    instrumentation.waitForIdleSync();
                    Thread.sleep(250);
                    var lightAppearance = new AtomicBoolean();
                    instrumentation.runOnMainSync(() -> lightAppearance.set(WindowCompat.getInsetsController(activity.getWindow(), activity.getWindow().getDecorView()).isAppearanceLightStatusBars()));
                    // La propriété Android "light appearance" produit des glyphes sombres sur fond clair.
                    assertEquals(theme == UiModeManager.MODE_NIGHT_NO, lightAppearance.get());
                } finally { instrumentation.runOnMainSync(activity::finish); }
            }
        } finally { mode.setApplicationNightMode(previous); }
    }
}
