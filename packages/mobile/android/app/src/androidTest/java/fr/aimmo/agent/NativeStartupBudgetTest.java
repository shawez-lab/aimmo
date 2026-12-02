package fr.aimmo.agent;

import static org.junit.Assert.assertTrue;
import static org.junit.Assert.assertEquals;

import android.content.Intent;
import android.os.Build;
import android.os.Process;
import android.content.pm.ApplicationInfo;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Mesure du code réellement servi, SDK inclus ; aucune clé ni réponse de données n’est recueillie. */
@RunWith(AndroidJUnit4.class)
public class NativeStartupBudgetTest {
    @Test(timeout = 120000)
    public void recordsActualInjectedStartupWithoutAccess() throws Exception {
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        var context = instrumentation.getTargetContext();
        // Ce relevé détruit seulement l’état d’un appareil de test éphémère, jamais celui d’un téléphone personnel.
        assertTrue("Un émulateur neuf est nécessaire", Build.PRODUCT.startsWith("sdk_"));
        assertTrue("La capture DevTools appartient uniquement au binaire de test", (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        for (String name : new String[] { "startup-source-android.json", "startup-cdp-request.json", "startup-cdp-ack.json" }) new File(context.getFilesDir(), name).delete();
        var store = new SessionStore(context);
        store.write(new JSONObject().put("primary", JSONObject.NULL).put("management", JSONObject.NULL));
        Intent intent = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        MainActivity activity = (MainActivity) instrumentation.startActivitySync(intent);
        try {
            boolean ready = false;
            for (int i = 0; i < 40 && !ready; i++) {
                ready = "true".equals(evaluate(activity, "!!globalThis.AIMMO_NATIVE_AUTH && !!globalThis.AIMMO_NATIVE_READY && !!document.getElementById('connexion') && getComputedStyle(document.getElementById('connexion')).display !== 'none' && !document.getElementById('native-liaison')"));
                if (!ready) Thread.sleep(200);
            }
            assertTrue("La vraie connexion native doit s’ouvrir avant le relevé", ready);
            instrumentation.runOnMainSync(() -> WebView.setWebContentsDebuggingEnabled(true));
            assertTrue(store.read().isNull("primary")); assertTrue(store.read().isNull("management"));
            String collector;
            try (var stream = instrumentation.getContext().getAssets().open("startup-collect.js")) {
                collector = new String(stream.readAllBytes(), StandardCharsets.UTF_8);
            }
            evaluate(activity, collector);
            String raw = null;
            for (int i = 0; i < 80 && raw == null; i++) {
                Object value = new JSONTokener(evaluate(activity, "globalThis.__aimmoStartupSources || null")).nextValue();
                if (value instanceof String) raw = (String) value;
                else Thread.sleep(100);
            }
            assertTrue("Le SDK doit rendre le relevé complet", raw != null && !raw.equals("mesure_indisponible"));
            JSONObject source = new JSONObject(raw);
            JSONArray catalogue = new JSONArray(), served = source.getJSONArray("served");
            for (int i = 0; i < served.length(); i++) {
                String path = served.getJSONObject(i).getString("path");
                assertTrue(path.matches("/app/[A-Za-z0-9_./-]*") && !path.contains(".."));
                String asset = path.equals("/app/") ? "public/app/index.html" : "public" + path;
                try (var stream = context.getAssets().open(asset)) {
                    catalogue.put(new JSONObject().put("path", path).put("source", new String(stream.readAllBytes(), StandardCharsets.UTF_8)));
                }
            }
            source.put("catalogue", catalogue);
            File file = new File(context.getFilesDir(), "startup-source-android.json");
            try (var out = new FileOutputStream(file)) { out.write(source.toString().getBytes(StandardCharsets.UTF_8)); }
            assertTrue(file.length() > 0);
            assertEquals("android", source.getString("platform"));
            // L’hôte inspecte CETTE WebView vivante. Aucun JSInjector ni seconde instance du SDK.
            String nonce = UUID.randomUUID().toString();
            File request = new File(context.getFilesDir(), "startup-cdp-request.json");
            try (var out = new FileOutputStream(request)) {
                out.write(new JSONObject().put("pid", Process.myPid()).put("nonce", nonce).put("url", "https://localhost/app/").toString().getBytes(StandardCharsets.UTF_8));
            }
            File ack = new File(context.getFilesDir(), "startup-cdp-ack.json");
            boolean captured = false;
            for (int i = 0; i < 450 && !captured; i++) {
                if (ack.isFile()) {
                    try (var stream = new java.io.FileInputStream(ack)) {
                        JSONObject answer = new JSONObject(new String(stream.readAllBytes(), StandardCharsets.UTF_8));
                        captured = nonce.equals(answer.optString("nonce")) && answer.optBoolean("ok", false);
                    } catch (java.io.IOException | org.json.JSONException notCompleteYet) { /* Le prochain tour relit le petit accusé complet. */ }
                }
                if (!captured) Thread.sleep(100);
            }
            assertTrue("La source réellement exécutée doit être recueillie par CDP avant de fermer cette WebView", captured);
        } finally {
            instrumentation.runOnMainSync(() -> WebView.setWebContentsDebuggingEnabled(false));
            for (String name : new String[] { "startup-source-android.json", "startup-cdp-request.json", "startup-cdp-ack.json" }) new File(context.getFilesDir(), name).delete();
            instrumentation.runOnMainSync(activity::finish);
            store.write(new JSONObject().put("primary", JSONObject.NULL).put("management", JSONObject.NULL));
        }
    }

    private String evaluate(MainActivity activity, String script) throws Exception {
        var result = new AtomicReference<String>();
        var latch = new CountDownLatch(1);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> activity.getBridge().getWebView().evaluateJavascript(script, (value) -> { result.set(value); latch.countDown(); }));
        assertTrue("La WebView doit répondre", latch.await(5, TimeUnit.SECONDS));
        return result.get();
    }
}
