package com.mywallet.tracker

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI

internal class ApiError(val status: Int) : Exception("Wallet server returned HTTP $status")

internal class TrackerApi(private val base: String, private val token: String) {
    fun call(path: String, method: String = "GET", body: JSONObject? = null): JSONObject {
        val url = URI(validateBase(base) + "/api/payments/device" + path).toURL()
        val connection = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 12_000
            readTimeout = 12_000
            instanceFollowRedirects = false
            setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
            }
        }
        try {
            if (body != null) connection.outputStream.use { it.write(body.toString().toByteArray()) }
            val status = connection.responseCode
            if (status !in 200..299) throw ApiError(status)
            return if (status == 204) JSONObject() else connection.inputStream.bufferedReader().use { JSONObject(it.readText()) }
        } finally {
            connection.disconnect()
        }
    }

    companion object {
        fun validateBase(url: String): String {
            val clean = url.trim().trimEnd('/')
            val uri = URI(clean)
            require(uri.host != null && uri.userInfo == null && uri.fragment == null && uri.query == null && uri.path.isEmpty())
            require(uri.scheme == "https" || (BuildConfig.DEBUG && uri.scheme == "http" &&
                (uri.host in listOf("localhost", "127.0.0.1", "10.0.2.2") || uri.host.startsWith("192.168."))))
            return clean
        }

        fun from(store: TrackerStore): TrackerApi? {
            val url = store.url ?: return null
            val token = store.token ?: return null
            return TrackerApi(url, token)
        }
    }
}
