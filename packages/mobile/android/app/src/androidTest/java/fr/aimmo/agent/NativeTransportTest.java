package fr.aimmo.agent;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.getcapacitor.JSObject;
import com.getcapacitor.JSValue;
import com.getcapacitor.PluginCall;
import com.getcapacitor.plugin.util.CapacitorHttpUrlConnection;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Vérifie les octets effectivement écrits par le SDK natif, sans ouvrir de connexion réseau. */
@RunWith(AndroidJUnit4.class)
public class NativeTransportTest {
    static class CapturingConnection extends HttpURLConnection {
        final ByteArrayOutputStream body = new ByteArrayOutputStream();
        CapturingConnection() throws Exception { super(new URL("https://transport.example.test/v1/essai")); }
        @Override public OutputStream getOutputStream() { return body; }
        @Override public void connect() {}
        @Override public void disconnect() {}
        @Override public boolean usingProxy() { return false; }
    }

    @Test
    public void jsonRemainsUtf8AndRedirectsStayDisabled() throws Exception {
        String json = "{\"note\":\"Essai inventé\"}";
        var connection = new CapturingConnection();
        var http = new CapacitorHttpUrlConnection(connection);
        http.setRequestHeaders(new JSObject().put("Content-Type", "application/json"));
        http.setDisableRedirects(true);
        var call = new PluginCall(null, "CapacitorHttp", "essai", "request", new JSObject().put("data", json));
        http.setRequestBody(call, new JSValue(call, "data"), null);
        assertArrayEquals(json.getBytes(StandardCharsets.UTF_8), connection.body.toByteArray());
        assertFalse(connection.getInstanceFollowRedirects());
    }

    @Test
    public void binaryRemainsBinary() throws Exception {
        var connection = new CapturingConnection();
        var http = new CapacitorHttpUrlConnection(connection);
        http.setRequestHeaders(new JSObject().put("Content-Type", "application/octet-stream"));
        var call = new PluginCall(null, "CapacitorHttp", "essai", "request", new JSObject().put("data", "AID/DA=="));
        http.setRequestBody(call, new JSValue(call, "data"), "file");
        assertArrayEquals(new byte[] { 0, (byte) 128, (byte) 255, 12 }, connection.body.toByteArray());
    }
}
