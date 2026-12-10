package com.mywallet.tracker

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.util.concurrent.Executors
import kotlin.math.abs

class PaymentListener : NotificationListenerService() {
    private val executor = Executors.newSingleThreadExecutor()

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val store = TrackerStore(this)
        if (sbn.packageName !in store.apps || sbn.packageName !in PaymentParser.apps) return
        if (sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        val extras = sbn.notification.extras ?: return
        val fields = listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT, Notification.EXTRA_BIG_TEXT)
            .mapNotNull { extras.getCharSequence(it)?.toString() }
        executor.execute {
            if (sbn.packageName !in store.apps) return@execute
            val posted = sbn.notification.`when`.takeIf { it > 0 && abs(sbn.postTime - it) < 300_000 } ?: sbn.postTime
            val detected = PaymentParser.parse(sbn.packageName, sbn.key, posted, fields) ?: return@execute
            if (store.capture(detected, false)) WalletSync.enqueue(this)
        }
    }

    override fun onDestroy() {
        executor.shutdown()
        super.onDestroy()
    }
}
