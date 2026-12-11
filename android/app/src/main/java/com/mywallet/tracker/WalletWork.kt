package com.mywallet.tracker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.text.NumberFormat
import java.util.Locale

internal object WalletSync {
    private val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    fun enqueue(context: Context, refreshWidget: Boolean = false) {
        val request = OneTimeWorkRequestBuilder<UploadWorker>().setConstraints(connected)
            .setInputData(workDataOf("refreshWidget" to refreshWidget))
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build()
        WorkManager.getInstance(context).enqueueUniqueWork("wallet-upload", ExistingWorkPolicy.APPEND_OR_REPLACE, request)
    }
    fun start(context: Context) {
        enqueue(context)
        val request = PeriodicWorkRequestBuilder<UploadWorker>(6, TimeUnit.HOURS).setConstraints(connected).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork("wallet-refresh", ExistingPeriodicWorkPolicy.KEEP, request)
    }
    fun stop(context: Context) {
        val manager = WorkManager.getInstance(context)
        manager.cancelUniqueWork("wallet-upload")
        manager.cancelUniqueWork("wallet-refresh")
        manager.cancelAllWorkByTag("wallet-reminder")
        manager.cancelAllWorkByTag("wallet-review")
        context.getSystemService(NotificationManager::class.java).cancelAll()
    }
}

class UploadWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result = synchronized(uploadLock) { upload() }

    private fun upload(): Result {
        val store = TrackerStore(applicationContext)
        val token = store.token ?: return Result.success()
        val api = TrackerApi.from(store) ?: return Result.success()
        return try {
            var ledgerChanged = false
            for (draft in store.drafts().filter { QuickEntry.retryable(it.optString("syncState")) }) {
                if (isStopped || store.token != token) return Result.success()
                val id = draft.getString("clientId")
                if (!store.draftState(id, "syncing", token)) return Result.retry()
                try {
                    api.call("/widget/transactions", "POST", draft)
                } catch (error: ApiError) {
                    val state = QuickEntry.uploadFailure(error.status)
                    store.draftState(id, state, token)
                    if (state == "failed") continue
                    throw error
                }
                if (isStopped || store.token != token) return Result.success()
                if (!store.draftState(id, "synced", token)) return Result.retry()
                ledgerChanged = true
            }
            for (event in store.queue()) {
                if (isStopped || store.token != token) return Result.success()
                val path = if (event.optBoolean("simulated")) "/simulate" else "/events"
                val response = try { api.call(path, "POST", event) } catch (error: ApiError) {
                    if (error.status == 400) {
                        store.complete(event, null)
                        continue
                    }
                    throw error
                }
                if (isStopped || store.token != token) return Result.success()
                val detection = response.getJSONObject("detection")
                val transaction = response.optJSONObject("transaction")
                if (transaction != null && detection.optString("outcome") == "recorded" &&
                    transaction.optString("categoryReview") == "pending") {
                    WalletNotifications.review(applicationContext, transaction)
                }
                store.complete(event, detection)
                if (transaction != null && !event.optBoolean("simulated")) ledgerChanged = true
            }
            val cachedAt = store.snapshot()?.optLong("asOf") ?: 0
            if (ledgerChanged || inputData.getBoolean("refreshWidget", false) ||
                System.currentTimeMillis() - cachedAt >= 15 * 60_000) {
                val snapshot = try { api.call("/widget") } catch (error: ApiError) {
                    // An older server can still sync notifications and reminders.
                    if (error.status == 404) null else throw error
                }
                if (snapshot != null && store.token == token && !store.saveSnapshot(snapshot, token)) return Result.retry()
            }
            val reminders = api.call("/reminders").getJSONArray("reminders")
            if (isStopped || store.token != token) return Result.success()
            val manager = WorkManager.getInstance(applicationContext)
            val previous = store.reminders
            val items = (0 until reminders.length()).map(reminders::getJSONObject).associateBy { it.getString("key") }
            if (!store.saveReminders(items)) return Result.retry()
            for ((key, item) in items) {
                val delay = item.getLong("at") - System.currentTimeMillis()
                if (delay < 0) continue
                val request = OneTimeWorkRequestBuilder<ReminderWorker>()
                    .setInitialDelay(delay, TimeUnit.MILLISECONDS)
                    .setInputData(workDataOf("key" to key, "owner" to store.owner))
                    .addTag("wallet-reminder").build()
                manager.enqueueUniqueWork("wallet-" + key, ExistingWorkPolicy.KEEP, request)
            }
            (previous - items.keys).forEach { manager.cancelUniqueWork("wallet-" + it) }
            Result.success()
        } catch (error: ApiError) {
            if (error.status == 401 || error.status == 403) {
                store.revoke(token)
                WalletNotifications.show(applicationContext, "pairing", "Android pairing needs attention", "Open My Wallet to reconnect this device.")
                Result.success()
            } else Result.retry()
        } catch (_: Exception) {
            Result.retry()
        } finally {
            QuickAddWidget.refresh(applicationContext)
        }
    }

    companion object { private val uploadLock = Any() }
}

class ReminderWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val key = inputData.getString("key") ?: return Result.failure()
        val store = TrackerStore(applicationContext)
        if (store.owner == inputData.getString("owner")) {
            store.takeReminder(key)?.let { WalletNotifications.show(applicationContext, key, "Bill reminder", it) }
        }
        return Result.success()
    }
}

class CategoryWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val store = TrackerStore(applicationContext)
        if (store.owner != inputData.getString("owner")) return Result.failure()
        val api = TrackerApi.from(store) ?: return Result.failure()
        val id = inputData.getString("id") ?: return Result.failure()
        val action = inputData.getString("action") ?: return Result.failure()
        val payload = JSONObject().put("action", action)
        inputData.getString("category")?.let { payload.put("category", it) }
        return try {
            api.call("/review/" + id, "PUT", payload)
            applicationContext.getSystemService(NotificationManager::class.java).cancel(id, 1)
            WalletSync.enqueue(applicationContext, refreshWidget = true)
            Result.success()
        } catch (error: ApiError) {
            if (error.status in 400..499) Result.failure() else Result.retry()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        fun enqueue(context: Context, id: String, action: String, category: String? = null) {
            val owner = TrackerStore(context).owner ?: return
            val request = OneTimeWorkRequestBuilder<CategoryWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setInputData(workDataOf("id" to id, "owner" to owner, "action" to action, "category" to category))
                .addTag("wallet-review").build()
            WorkManager.getInstance(context).enqueueUniqueWork("wallet-review-" + id, ExistingWorkPolicy.REPLACE, request)
        }
    }
}

class ReviewReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val action = intent.action ?: return
        if (action in listOf("confirmed", "ignored") && TrackerStore(context).owner == intent.getStringExtra("owner")) {
            CategoryWorker.enqueue(context, id, action)
        }
    }
}

internal object WalletNotifications {
    private fun manager(context: Context): NotificationManager =
        context.getSystemService(NotificationManager::class.java).also {
            it.createNotificationChannel(NotificationChannel("wallet", "My Wallet alerts", NotificationManager.IMPORTANCE_DEFAULT))
        }
    private fun application(context: Context): PendingIntent = PendingIntent.getActivity(context, 0,
        Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    private fun builder(context: Context) = Notification.Builder(context, "wallet")
        .setSmallIcon(android.R.drawable.ic_dialog_info).setVisibility(Notification.VISIBILITY_PRIVATE)
        .setAutoCancel(true)

    fun show(context: Context, key: String, title: String, text: String) {
        val manager = manager(context)
        if (manager.areNotificationsEnabled()) manager.notify(key, 1,
            builder(context).setContentTitle(title).setContentText(text).setContentIntent(application(context)).build())
    }

    fun review(context: Context, transaction: JSONObject) {
        val manager = manager(context)
        if (!manager.areNotificationsEnabled()) return
        val id = transaction.getString("_id")
        val category = transaction.optJSONObject("category")?.optString("name") ?: "Other"
        val owner = TrackerStore(context).owner
        val change = PendingIntent.getActivity(context, id.hashCode(),
            Intent(context, ReviewActivity::class.java).putExtra("id", id).putExtra("owner", owner),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        fun action(value: String) = PendingIntent.getBroadcast(context, id.hashCode(),
            Intent(context, ReviewReceiver::class.java).setAction(value).putExtra("id", id).putExtra("owner", owner),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val amount = NumberFormat.getCurrencyInstance(Locale.forLanguageTag("en-IN"))
            .format(transaction.optLong("amountMinor") / 100.0)
        val app = transaction.optString("paymentApp")
        val merchant = transaction.optString("merchant").takeIf { it.isNotBlank() }
        val categorySource = when (transaction.optJSONObject("categorization")?.optString("confidence")) {
            "preference" -> "Your preference"
            "supported" -> "Model suggestion"
            "review" -> "Needs review"
            else -> null
        }
        val text = listOfNotNull(amount, merchant, app, "Suggested " + category, categorySource).joinToString(" · ")
        val shortTitle = if (transaction.optString("source") == "simulation") "Simulated payment" else "Review a recorded payment"
        manager.notify(id, 1, builder(context).setContentTitle(shortTitle)
            .setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(change)
            .addAction(Notification.Action.Builder(null, "Confirm", action("confirmed")).build())
            .addAction(Notification.Action.Builder(null, "Change category", change).build())
            .addAction(Notification.Action.Builder(null, "Ignore", action("ignored")).build()).build())
    }
}
