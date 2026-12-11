package com.mywallet.tracker

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.RemoteViews
import java.text.DateFormat
import java.text.NumberFormat
import java.util.Currency
import java.util.Date
import java.util.Locale
import java.math.BigDecimal

internal fun walletMoney(minor: Long, currency: String): String {
    val unit = Currency.getInstance(currency)
    return NumberFormat.getCurrencyInstance(Locale.forLanguageTag("en-IN")).apply {
        this.currency = unit
        minimumFractionDigits = unit.defaultFractionDigits
        maximumFractionDigits = unit.defaultFractionDigits
    }.format(BigDecimal.valueOf(minor, unit.defaultFractionDigits))
}

class QuickAddWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { update(context, manager, it) }
        if (TrackerStore(context).owner != null) WalletSync.start(context)
    }
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        update(context, manager, id)
    }
    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == refreshAction) {
            WalletSync.enqueue(context, refreshWidget = true)
            refresh(context)
        }
    }

    companion object {
        private const val refreshAction = "com.mywallet.tracker.WIDGET_REFRESH"
        private val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            manager.getAppWidgetIds(ComponentName(context, QuickAddWidget::class.java)).forEach {
                update(context, manager, it)
            }
        }

        private fun update(context: Context, manager: AppWidgetManager, id: Int) {
            val options = manager.getAppWidgetOptions(id)
            val expanded = QuickEntry.expanded(options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
                options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT))
            val views = RemoteViews(context.packageName, if (expanded) R.layout.widget_expanded else R.layout.widget_compact)
            fun action(view: Int, mode: String, code: Int) {
                val intent = Intent(context, QuickAddActivity::class.java).setAction("com.mywallet.quick." + mode)
                    .putExtra("mode", mode).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                views.setOnClickPendingIntent(view, PendingIntent.getActivity(context, code, intent, flags))
            }
            action(R.id.widget_expense, "expense", 11)
            if (expanded) {
                action(R.id.widget_income, "income", 12)
                views.setOnClickPendingIntent(R.id.widget_status, PendingIntent.getBroadcast(context, 13,
                    Intent(context, QuickAddWidget::class.java).setAction(refreshAction), flags))
                val store = TrackerStore(context)
                val paired = runCatching { store.token != null }.getOrDefault(false)
                val snapshot = runCatching { store.snapshot() }.getOrNull()
                val pending = if (paired) runCatching { store.drafts().count { it.optString("syncState") != "synced" } }
                    .getOrDefault(0) else 0
                val show = QuickEntry.visibleAmounts(paired, store.privateWidget, snapshot != null)
                val time = snapshot?.optLong("asOf") ?: 0
                val status = when {
                    !paired -> "Pair My Wallet"
                    store.privateWidget -> "Amounts hidden"
                    !show -> "Awaiting wallet data"
                    QuickEntry.stale(time, System.currentTimeMillis()) -> "Stale · " + DateFormat.getDateTimeInstance(
                        DateFormat.SHORT, DateFormat.SHORT).format(Date(time))
                    else -> "Updated " + DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(time))
                }
                if (show && snapshot != null) {
                    val currency = snapshot.getString("currency")
                    views.setTextViewText(R.id.widget_today, "Today · " + walletMoney(snapshot.getLong("todayMinor"), currency))
                    views.setTextViewText(R.id.widget_month, "Month · " + walletMoney(snapshot.getLong("monthMinor"), currency))
                    views.setTextViewText(R.id.widget_budget, if (snapshot.isNull("budgetMinor")) "No monthly budget" else
                        "Budget left · " + walletMoney(snapshot.getLong("budgetMinor"), currency))
                } else {
                    views.setTextViewText(R.id.widget_today, if (store.privateWidget) "My Wallet Quick Add" else
                        context.getString(R.string.widget_unavailable))
                    views.setTextViewText(R.id.widget_month, "")
                    views.setTextViewText(R.id.widget_budget, "")
                }
                val syncText = status + if (pending == 0) "" else " · $pending unsynced"
                views.setTextViewText(R.id.widget_status, syncText)
                views.setContentDescription(R.id.widget_status, "$syncText. Tap to refresh.")
            }
            manager.updateAppWidget(id, views)
        }
    }
}
