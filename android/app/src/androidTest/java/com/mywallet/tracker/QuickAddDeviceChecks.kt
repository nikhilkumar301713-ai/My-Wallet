package com.mywallet.tracker

import android.app.Activity
import android.app.Instrumentation
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import org.json.JSONObject
import java.util.UUID

// Run on an isolated emulator with am instrument; this package contains only synthetic accounts.
class QuickAddDeviceChecks : Instrumentation() {
    private var mode = "storage"
    private var arguments = Bundle()

    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        this.arguments = arguments ?: Bundle()
        mode = this.arguments.getString("mode") ?: "storage"
        start()
    }

    override fun onStart() {
        val result = Bundle()
        val outcome = runCatching {
            when (mode) {
                "pin-compact" -> pin(false)
                "pin-expanded" -> pin(true)
                "pair" -> pair()
                else -> verify()
            }
        }
        result.putString("stream", if (outcome.isSuccess) "Quick Add device checks passed" else
            "Quick Add device checks failed: " + outcome.exceptionOrNull()?.let { it.javaClass.simpleName + ": " + it.message })
        finish(if (outcome.isSuccess) Activity.RESULT_OK else Activity.RESULT_CANCELED, result)
    }

    private fun pin(expanded: Boolean) {
        check(Build.VERSION.SDK_INT >= 28)
        val app = targetContext
        val activity = startActivitySync(Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        waitForIdleSync()
        val manager = app.getSystemService(AppWidgetManager::class.java)
        val widget = ComponentName(app, QuickAddWidget::class.java)
        check(manager.isRequestPinAppWidgetSupported) { "The installed launcher cannot pin widgets" }
        val initial = manager.getAppWidgetIds(widget).toSet()
        var queued = false
        runOnMainSync {
            manager.updateAppWidgetProviderInfo(widget,
                if (expanded) "com.mywallet.tracker.EMULATOR_EXPANDED_WIDGET" else null)
            queued = manager.requestPinAppWidget(widget, null, null)
        }
        check(queued) { "Launcher declined the widget pin request" }
        val deadline = SystemClock.elapsedRealtime() + 55_000
        while (SystemClock.elapsedRealtime() < deadline) {
            val added = manager.getAppWidgetIds(widget).firstOrNull { it !in initial }
            if (added != null) {
                val options = manager.getAppWidgetOptions(added)
                val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
                val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)
                if (width > 0 && height > 0 && QuickEntry.expanded(width, height) == expanded) {
                    // Send RemoteViews before instrumentation exits and Android can stop this process.
                    QuickAddWidget.refresh(app)
                    waitForIdleSync()
                    return
                }
            }
            SystemClock.sleep(200)
        }
        error("Launcher did not bind a widget at the requested size")
    }

    private fun views(root: View): Sequence<View> = sequence {
        yield(root)
        if (root is ViewGroup) {
            for (index in 0 until root.childCount) yieldAll(views(root.getChildAt(index)))
        }
    }

    private fun pair() {
        val server = checkNotNull(arguments.getString("server"))
        val deviceKey = checkNotNull(arguments.getString("deviceKey"))
        val activity = startActivitySync(Intent(targetContext, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        waitForIdleSync()
        runOnMainSync {
            val controls = views(activity.window.decorView).toList()
            val fields = controls.filterIsInstance<EditText>()
            fields.single { it.hint == "Wallet server URL" }.setText(server)
            fields.single { it.hint == "Device key" }.setText(deviceKey)
            val pairButton = controls.filterIsInstance<Button>().single { it.text == "Pair device" }
            check(pairButton.performClick()) { "Could not submit the pairing form" }
        }
        val deadline = SystemClock.elapsedRealtime() + 25_000
        val store = TrackerStore(targetContext)
        while (SystemClock.elapsedRealtime() < deadline) {
            if (store.token == deviceKey) {
                var rendered = false
                runOnMainSync {
                    rendered = views(activity.window.decorView).filterIsInstance<Button>()
                        .any { it.text.toString() == "Sync and refresh detection history" }
                }
                if (rendered) return
            }
            SystemClock.sleep(200)
        }
        error("Pairing form did not save credentials after submission")
    }

    private fun verify() {
        val context = targetContext
        val provider = ComponentName(context, QuickAddWidget::class.java)
        check(AppWidgetManager.getInstance(context).installedProviders.any { it.provider == provider })
        val owner = UUID.randomUUID().toString()
        val other = UUID.randomUUID().toString()
        val clientId = UUID.randomUUID().toString()
        val server = "https://fixture.example.invalid"
        val token = "fixture-test-only"
        val begin = System.nanoTime()
        try {
            val writer = TrackerStore(context)
            check(writer.pair(owner, server, token, "INR"))
            val scope = checkNotNull(writer.scope)
            val item = JSONObject().put("clientId", clientId).put("owner", owner)
                .put("currency", "INR").put("amountMinor", 1200).put("createdAt", 1L)
            check(writer.saveDraft(item, scope))
            check(writer.saveDraft(item, scope))
            val reopened = TrackerStore(context)
            check(reopened.drafts().single().getLong("amountMinor") == 1200L)
            check(reopened.draftState(clientId, "syncing", token))
            check(QuickEntry.retryable(TrackerStore(context).drafts().single().getString("syncState")))
            reopened.revoke(token)
            check(reopened.token == null && reopened.drafts().single().getString("syncState") == "auth")
            check(reopened.pair(other, server, token, "USD"))
            check(reopened.snapshot() == null && reopened.drafts().isEmpty())
            check(!reopened.saveDraft(item, scope))
            check(reopened.privateWidget)
            check(reopened.pair(owner, server, token, "INR"))
            check(reopened.drafts().single().getString("clientId") == clientId)
            check(reopened.draftState(clientId, "synced", token))
            check(!reopened.drafts().single().has("amountMinor"))
            sendStatus(0, Bundle().apply { putString("stream", "Storage fixture completed in " +
                (System.nanoTime() - begin) / 1_000_000 + " ms\n") })
        } finally {
            TrackerStore(context).clear()
        }
    }
}
