package fr.aimmo.agent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AimmoSession")
public class SessionPlugin extends Plugin {
    @PluginMethod
    public void read(PluginCall call) {
        try { call.resolve(JSObject.fromJSONObject(new SessionStore(getContext()).read())); }
        catch (Exception ignored) { call.reject("connexion_indisponible"); }
    }

    @PluginMethod
    public void write(PluginCall call) {
        try { new SessionStore(getContext()).write(call.getData()); call.resolve(); }
        catch (Exception ignored) { call.reject("connexion_indisponible"); }
    }
}
