package com.mywallet.tracker

import android.app.Activity
import android.app.Instrumentation
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.os.Bundle
import org.json.JSONObject
import java.util.UUID

// Run on an isolated emulator with am instrument; this package contains only synthetic accounts.
class QuickAddDeviceChecks : Instrumentation() {
    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        start()
    }

    override fun onStart() {
        val result = Bundle()
        val outcome = runCatching { verify() }
        result.putString("stream", if (outcome.isSuccess) "Quick Add device checks passed" else
            "Quick Add device checks failed: " + outcome.exceptionOrNull()?.javaClass?.simpleName)
        finish(if (outcome.isSuccess) Activity.RESULT_OK else Activity.RESULT_CANCELED, result)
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
