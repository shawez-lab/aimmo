package fr.aimmo.agent;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Les deux accès forment un seul enregistrement chiffré, confirmé seulement après commit. */
final class SessionStore {
    static final String PREFERENCES = "aimmo.session.protected";
    static final String RECORD = "record";
    private static final String ALIAS = "fr.aimmo.agent.session.v1";
    private static final String LAUNCH = UUID.randomUUID().toString();
    private static final Object LOCK = new Object();
    private final SharedPreferences preferences;

    SessionStore(Context context) { preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE); }

    private SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        if (!create) throw new IllegalStateException("connexion_indisponible");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).setKeySize(256).build());
        return generator.generateKey();
    }

    private static Object token(JSONObject values, String slot) throws Exception {
        if (!values.has(slot)) throw new IllegalArgumentException("connexion_indisponible");
        Object value = values.get(slot);
        if (value == JSONObject.NULL) return value;
        if (!(value instanceof String)) throw new IllegalArgumentException("connexion_indisponible");
        String text = (String) value;
        if (text.length() < 32 || text.length() > 4096 || java.util.regex.Pattern.compile("[\\x00-\\x1f\\x7f]").matcher(text).find()) throw new IllegalArgumentException("connexion_indisponible");
        return text;
    }

    JSONObject read() throws Exception {
        synchronized (LOCK) {
            String saved = preferences.getString(RECORD, null);
            JSONObject out = new JSONObject().put("initialized", saved != null).put("primary", JSONObject.NULL).put("management", JSONObject.NULL).put("launchId", LAUNCH);
            if (saved == null) return out;
            JSONObject encrypted = new JSONObject(saved);
            byte[] iv = Base64.decode(encrypted.getString("iv"), Base64.NO_WRAP);
            if (iv.length != 12) throw new IllegalStateException("connexion_indisponible");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, iv));
            JSONObject values = new JSONObject(new String(cipher.doFinal(Base64.decode(encrypted.getString("ciphertext"), Base64.NO_WRAP)), StandardCharsets.UTF_8));
            out.put("primary", token(values, "primary")).put("management", token(values, "management"));
            return out;
        }
    }

    void write(JSONObject values) throws Exception {
        synchronized (LOCK) {
            JSONObject pair = new JSONObject().put("primary", token(values, "primary")).put("management", token(values, "management"));
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            byte[] encrypted = cipher.doFinal(pair.toString().getBytes(StandardCharsets.UTF_8));
            JSONObject record = new JSONObject().put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)).put("ciphertext", Base64.encodeToString(encrypted, Base64.NO_WRAP));
            if (!preferences.edit().putString(RECORD, record.toString()).commit()) throw new IllegalStateException("connexion_indisponible");
        }
    }
}
