package fr.aimmo.agent;

import static org.junit.Assert.*;
import android.content.Context;
import android.util.Base64;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Vrai AndroidKeyStore du simulateur ; accès synthétiques, jamais utilisés pour appeler l’API. */
@RunWith(AndroidJUnit4.class)
public class NativeSessionTest {
    private static JSONObject pair(Object primary, Object management) throws Exception {
        return new JSONObject().put("primary", primary).put("management", management);
    }
    @Test
    public void encryptedPairSurvivesNewStoreAndLogoutIsDurable() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        var prefs = context.getSharedPreferences(SessionStore.PREFERENCES, Context.MODE_PRIVATE);
        prefs.edit().clear().commit();
        var first = new SessionStore(context);
        try {
            assertFalse(first.read().getBoolean("initialized"));
            String primary = "acces-invente-android-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
            String management = "acces-invente-direction-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
            first.write(pair(primary, management));
            String encrypted = prefs.getString(SessionStore.RECORD, "");
            assertFalse(encrypted.contains(primary));
            assertFalse(encrypted.contains(management));
            var second = new SessionStore(context);
            assertEquals(primary, second.read().getString("primary"));
            assertEquals(management, second.read().getString("management"));
            first.write(pair(primary, management));
            assertNotEquals(encrypted, prefs.getString(SessionStore.RECORD, "")); // IV aléatoire à chaque écriture.
            assertThrows(Exception.class, () -> first.write(pair("trop-court", management)));
            assertEquals(primary, second.read().getString("primary"));
            first.write(pair(JSONObject.NULL, JSONObject.NULL));
            var relaunched = new SessionStore(context).read();
            assertTrue(relaunched.getBoolean("initialized"));
            assertTrue(relaunched.isNull("primary"));
            assertTrue(relaunched.isNull("management"));
            // Une altération du chiffré valide structurellement doit échouer sur son authentification GCM.
            var tampered = new JSONObject(prefs.getString(SessionStore.RECORD, ""));
            byte[] bytes = Base64.decode(tampered.getString("ciphertext"), Base64.NO_WRAP);
            bytes[0] ^= 1;
            tampered.put("ciphertext", Base64.encodeToString(bytes, Base64.NO_WRAP));
            prefs.edit().putString(SessionStore.RECORD, tampered.toString()).commit();
            assertThrows(Exception.class, () -> new SessionStore(context).read());
            // Une corruption n’est jamais assimilée à une absence de connexion ni migrée depuis le web.
            prefs.edit().putString(SessionStore.RECORD, "enregistrement-invente-corrompu").commit();
            assertThrows(Exception.class, () -> new SessionStore(context).read());
        } finally { prefs.edit().clear().commit(); }
    }
}
