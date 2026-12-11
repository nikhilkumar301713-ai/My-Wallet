package com.mywallet.tracker

import android.Manifest
import android.app.Activity
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat
import java.text.DateFormat
import java.util.Date
import java.util.UUID

open class WalletActivity : Activity() {
    protected lateinit var column: LinearLayout
    protected fun screen(title: String, intro: String) {
        column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(38), dp(22), dp(30))
            setBackgroundColor(Color.rgb(246, 249, 249))
        }
        setContentView(ScrollView(this).apply { addView(column) })
        label(title, 26)
        label(intro)
    }
    private fun dp(value: Int) = (resources.displayMetrics.density * value).toInt()
    protected fun label(text: String, size: Int = 15): TextView = TextView(this).apply {
        this.text = text
        textSize = size.toFloat()
        setTextColor(Color.rgb(18, 43, 56))
        setPadding(0, dp(7), 0, dp(7))
        column.addView(this, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    }
    protected fun button(title: String, handler: () -> Unit): Button = Button(this).apply {
        text = title
        isAllCaps = false
        setOnClickListener { handler() }
        column.addView(this)
    }
    protected fun message(text: String) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()
}

class MainActivity : WalletActivity() {
    private lateinit var store: TrackerStore
    private var pairing = false
    private fun listenerAllowed(): Boolean {
        if (Build.VERSION.SDK_INT >= 27) {
            return getSystemService(NotificationManager::class.java)
                .isNotificationListenerAccessGranted(ComponentName(this, PaymentListener::class.java))
        }
        return packageName in NotificationManagerCompat.getEnabledListenerPackages(this)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = TrackerStore(this)
    }

    override fun onResume() {
        super.onResume()
        render()
        if (store.owner != null) WalletSync.start(this)
    }

    private fun field(hint: String, type: Int): EditText = EditText(this).apply {
        this.hint = hint
        inputType = type
        isSingleLine = true
        column.addView(this)
    }

    private fun render() {
        screen("Link payment apps", "My Wallet reads payment notices from your selected apps after you grant Android notification access. Matching happens on this device. Only extracted expense fields sync to your wallet.")
        val status = if (listenerAllowed()) "granted" else "off"
        label("Android notification access: " + status)
        button("Manage notification access") { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            button("Allow category and bill alerts") { requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 12) }
        }
        for ((pkg, name) in PaymentParser.apps) {
            column.addView(CheckBox(this).apply {
                text = name
                isChecked = pkg in store.apps
                setOnCheckedChangeListener { _, selected ->
                    store.apps = if (selected) store.apps + pkg else store.apps - pkg
                }
            })
        }
        label("Quick Add widget", 20)
        label("Touch and hold an empty part of your home screen, tap Widgets, and find My Wallet. Resize the widget to show monthly totals and Quick Add Income.")
        column.addView(CheckBox(this).apply {
            text = "Hide financial amounts on the home screen"
            isChecked = store.privateWidget
            setOnCheckedChangeListener { _, hidden ->
                store.privateWidget = hidden
                QuickAddWidget.refresh(this@MainActivity)
            }
        })
        button("View Quick Add sync status") { startActivity(Intent(this, QuickAddActivity::class.java).putExtra("mode", "queue")) }
        label(if (store.token == null) "Pair this device" else "This device is paired", 20)
        if (store.token == null) {
            label("Create a device key in the web Link Payment Apps screen and paste it here.")
            val url = field("Wallet server URL", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
            val key = field("Device key", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
            button(if (pairing) "Pairing…" else "Pair device") {
                if (pairing) return@button
                val target = runCatching { TrackerApi.validateBase(url.text.toString()) }.getOrElse {
                    message("Enter a valid HTTPS wallet server URL.")
                    return@button
                }
                val token = key.text.toString().trim()
                if (!Regex("mw_[a-f0-9]{64}").matches(token)) {
                    message("Paste the full device key from the web app.")
                    return@button
                }
                pairing = true
                Thread {
                    val result = runCatching {
                        val account = TrackerApi(target, token).call("/session")
                        check(store.pair(account.getString("userId"), target, token, account.optString("currency", "INR")))
                    }
                    runOnUiThread {
                        pairing = false
                        if (result.isSuccess) { QuickAddWidget.refresh(this); WalletSync.start(this); render() }
                        else message("Pairing failed. Check the server address and device key.")
                    }
                }.start()
            }
        } else {
            button("Sync and refresh detection history") { WalletSync.start(this); render() }
            button("Disconnect and clear local data") {
                android.app.AlertDialog.Builder(this).setTitle("Disconnect this device?")
                    .setMessage("Pending detections and device history will be cleared. Quick Add drafts stay encrypted until the same account is paired again.")
                    .setNegativeButton("Cancel", null).setPositiveButton("Disconnect") { _, _ ->
                        val api = TrackerApi.from(store)
                        WalletSync.stop(this)
                        store.clear()
                        QuickAddWidget.refresh(this)
                        Thread {
                            val revoked = runCatching { api?.call("/session", "DELETE") }.isSuccess
                            if (!revoked) runOnUiThread { message("Device disconnected locally. Revoke its key on the web if it is still listed.") }
                        }.start()
                        render()
                    }.show()
            }
            if (BuildConfig.DEBUG) button("Run labeled payment simulation") {
                val payment = PaymentParser.parse(PaymentParser.apps.keys.first(), UUID.randomUUID().toString(),
                    System.currentTimeMillis(), listOf("Payment successful", "₹350.00 paid to Zomato.")) ?: return@button
                if (store.capture(payment, true)) {
                    WalletSync.enqueue(this)
                    render()
                }
            }
        }
        label("Detection history", 20)
        val history = store.queue().map { it to "waiting for sync" } + store.history().map { it to it.optString("outcome") }
        if (history.isEmpty()) label("No detections yet.")
        history.forEach { (row, outcome) ->
            val name = PaymentParser.apps[row.optString("packageName")].orEmpty()
            val timestamp = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(row.getLong("observedAt")))
            val prefix = if (row.optBoolean("simulated")) "Simulation · " else ""
            label(prefix + name + " · " + row.getString("status") + " · " + outcome + "\n" + timestamp)
        }
    }
}

class ReviewActivity : WalletActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val id = intent.getStringExtra("id")
        val store = TrackerStore(this)
        val api = TrackerApi.from(store)
        if (id == null || api == null || store.owner != intent.getStringExtra("owner")) {
            finish()
            return
        }
        screen("Change expense category", "Choose the category for this recorded payment.")
        val status = label("Loading expense categories…")
        Thread {
            val categories = runCatching { api.call("/review/" + id).getJSONArray("categories") }.getOrNull()
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                if (categories == null) {
                    status.setText(R.string.load_categories_offline)
                    return@runOnUiThread
                }
                status.text = if (categories.length() == 0) getString(R.string.load_categories_empty) else ""
                for (i in 0 until categories.length()) {
                    val item = categories.getJSONObject(i)
                    button(item.getString("name")) {
                        CategoryWorker.enqueue(this, id, "confirmed", item.getString("_id"))
                        message("Category change queued for sync.")
                        finish()
                    }
                }
            }
        }.start()
    }
}
