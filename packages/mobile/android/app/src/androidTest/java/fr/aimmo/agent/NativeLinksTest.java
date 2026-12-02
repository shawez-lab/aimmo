package fr.aimmo.agent;

import static org.junit.Assert.assertTrue;
import android.content.Intent;
import android.net.Uri;
import android.app.Instrumentation;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Vrais intents et vrai plugin App ; aucun accès n’est donné à la WebView, donc aucune lecture de l’API. */
@RunWith(AndroidJUnit4.class)
public class NativeLinksTest {
    private void until(Instrumentation instrumentation, MainActivity activity, String expression) throws Exception {
        for (int attempt = 0; attempt < 40; attempt++) {
            var latch = new CountDownLatch(1);
            var value = new AtomicReference<String>();
            instrumentation.runOnMainSync(() -> activity.getBridge().getWebView().evaluateJavascript(expression, result -> { value.set(result); latch.countDown(); }));
            assertTrue("La WebView doit répondre", latch.await(2, TimeUnit.SECONDS));
            if ("true".equals(value.get())) return;
            Thread.sleep(200);
        }
        throw new AssertionError("Le lien natif ne rejoint pas l’écran attendu");
    }
    @Test
    public void coldAndWarmLinksRemainLocalAndUntrustedOriginIsRejected() throws Exception {
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        var context = instrumentation.getTargetContext();
        new SessionStore(context).write(new JSONObject().put("primary", JSONObject.NULL).put("management", JSONObject.NULL));
        var initial = new Intent(Intent.ACTION_VIEW, Uri.parse("https://aimmo-api.shawez.workers.dev/app/#clients"), context, MainActivity.class);
        initial.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        var activity = (MainActivity) instrumentation.startActivitySync(initial);
        try {
            until(instrumentation, activity, "location.host==='localhost' && location.hash==='#clients' && !!document.getElementById('connexion') && getComputedStyle(document.getElementById('connexion')).display!=='none'");
            var warm = new Intent(Intent.ACTION_VIEW, Uri.parse("https://aimmo-api.shawez.workers.dev/app/#mes-biens"), context, MainActivity.class);
            instrumentation.runOnMainSync(() -> instrumentation.callActivityOnNewIntent(activity, warm));
            until(instrumentation, activity, "location.host==='localhost' && location.hash==='#mes-biens'");
            var foreign = new Intent(Intent.ACTION_VIEW, Uri.parse("https://autre.example.test/app/#clients"), context, MainActivity.class);
            instrumentation.runOnMainSync(() -> instrumentation.callActivityOnNewIntent(activity, foreign));
            until(instrumentation, activity, "location.host==='localhost' && location.hash==='#mes-biens' && !!document.getElementById('native-liaison')");
            until(instrumentation, activity, "localStorage.getItem('aimmo.cle')===null && localStorage.getItem('aimmo.cle.direction')===null");
        } finally { instrumentation.runOnMainSync(activity::finish); }
    }
}
