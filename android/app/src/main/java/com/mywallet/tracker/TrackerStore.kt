package com.mywallet.tracker

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class TrackerStore(context: Context) {
    private val prefs = context.getSharedPreferences("tracker", Context.MODE_PRIVATE)

    var apps: Set<String>
        get() = prefs.getStringSet("apps", emptySet())!!.toSet()
        set(value) { prefs.edit().putStringSet("apps", value.toSet()).apply() }

    val owner: String? get() = prefs.getString("owner", null)
    val url: String? get() = prefs.getString("url", null)
    val token: String? get() = read("token")?.optString("token")
    val reminders: Set<String> get() = prefs.getStringSet("reminders", emptySet())!!.toSet()

    fun saveReminders(items: Map<String, JSONObject>) = synchronized(lock) {
        val editor = prefs.edit().putStringSet("reminders", items.keys.toSet())
        (reminders - items.keys).forEach { key ->
            editor.remove("reminder:" + key).remove("reminded:" + key)
        }
        items.forEach { (key, value) -> editor.putString("reminder:" + key, encrypt(value)) }
        editor.commit()
    }

    fun takeReminder(key: String): String? = synchronized(lock) {
        if (key !in reminders || prefs.getBoolean("reminded:" + key, false)) return null
        val text = read("reminder:" + key)?.optString("text")?.takeIf { it.isNotBlank() } ?: return null
        if (!prefs.edit().putBoolean("reminded:" + key, true).commit()) return null
        text
    }

    fun pair(owner: String, url: String, token: String) = synchronized(lock) {
        val settings = prefs.edit()
        if (this.owner != null && (this.owner != owner || this.url != url)) settings.clear()
        settings.putString("owner", owner).putString("url", url)
            .putString("token", encrypt(JSONObject().put("token", token))).commit()
    }

    fun clear() = synchronized(lock) { prefs.edit().clear().commit() }

    fun capture(payment: Payment, simulated: Boolean): Boolean = synchronized(lock) {
        if (owner == null || (token == null && !simulated)) return false
        val id = "event:" + payment.eventId
        if (prefs.contains(id) || prefs.contains("history:" + payment.eventId)) return false
        val item = JSONObject().put("eventId", payment.eventId)
            .put("packageName", payment.packageName).put("observedAt", payment.observedAt)
            .put("status", payment.status).put("merchant", payment.merchant)
            .put("reference", payment.reference).put("simulated", simulated)
        payment.amountMinor?.let { item.put("amountMinor", it) }
        put(id, item)
    }

    fun queue(): List<JSONObject> = keys("event:").mapNotNull(::read).sortedBy { it.optLong("observedAt") }

    fun complete(event: JSONObject, detection: JSONObject?): Unit = synchronized(lock) {
        val id = event.getString("eventId")
        if (!prefs.contains("event:" + id)) return@synchronized
        // History keeps status and timestamp only. Financial fields live in the ledger.
        val row = JSONObject()
        for (field in listOf("packageName", "status", "observedAt", "simulated")) row.put(field, event.get(field))
        row.put("outcome", detection?.optString("outcome") ?: "unable to sync")
        val editor = prefs.edit().remove("event:" + id).putString("history:" + id, encrypt(row))
        val older = keys("history:").mapNotNull { key -> read(key)?.let { key to it.optLong("observedAt") } }
            .sortedByDescending { it.second }.drop(99)
        older.forEach { editor.remove(it.first) }
        editor.commit()
    }

    fun history(): List<JSONObject> = keys("history:").mapNotNull(::read).sortedByDescending { it.optLong("observedAt") }

    private fun keys(prefix: String) = prefs.all.keys.filter { it.startsWith(prefix) }
    private fun put(key: String, value: JSONObject): Boolean = prefs.edit().putString(key, encrypt(value)).commit()
    private fun read(key: String): JSONObject? {
        val value = prefs.getString(key, null) ?: return null
        val data = Base64.decode(value, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, encryptionKey(), GCMParameterSpec(128, data, 0, 12))
        return JSONObject(String(cipher.doFinal(data, 12, data.size - 12), Charsets.UTF_8))
    }

    private fun encrypt(value: JSONObject): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, encryptionKey())
        return Base64.encodeToString(cipher.iv + cipher.doFinal(value.toString().toByteArray()), Base64.NO_WRAP)
    }

    private fun encryptionKey(): SecretKey = synchronized(lock) {
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keys.getKey("wallet-tracker", null) as? SecretKey) ?: KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore"
        ).apply {
            init(KeyGenParameterSpec.Builder("wallet-tracker", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    companion object { private val lock = Any() }
}
