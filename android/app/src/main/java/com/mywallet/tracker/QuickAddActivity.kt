package com.mywallet.tracker

import android.app.Activity
import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputFilter
import android.text.InputType
import android.view.View
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.text.DateFormat
import java.util.Calendar
import java.util.Date
import java.util.UUID

class QuickAddActivity : Activity() {
    private data class Label(val id: String?, val name: String, val type: String)
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var store: TrackerStore
    private lateinit var column: LinearLayout
    private var session: String? = null
    private var saving = false
    private val queueMode get() = intent.getStringExtra("mode") == "queue"
    private val tick = object : Runnable {
        override fun run() {
            if (queueMode) renderQueue()
            handler.postDelayed(this, 2000)
        }
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        store = TrackerStore(this)
        session = store.scope
        if (queueMode) renderQueue() else renderEntry(state?.getString("clientId") ?: UUID.randomUUID().toString())
    }

    private var draftId: String? = null
    override fun onSaveInstanceState(out: Bundle) {
        super.onSaveInstanceState(out)
        out.putString("clientId", draftId)
    }
    override fun onResume() {
        super.onResume()
        if (queueMode) handler.post(tick)
        else if (store.scope != session) finish()
    }
    override fun onPause() {
        handler.removeCallbacks(tick)
        super.onPause()
    }
    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()
    private fun root(title: String, description: String) {
        column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(22), dp(22), dp(24))
            setBackgroundColor(getColor(R.color.widget_surface))
        }
        setContentView(ScrollView(this).apply { fitsSystemWindows = true; addView(column) })
        label(title, 26)
        label(description)
    }
    private fun label(text: String, size: Int = 15, parent: LinearLayout = column) = TextView(this).apply {
        this.text = text
        textSize = size.toFloat()
        setTextColor(getColor(R.color.widget_ink))
        setPadding(0, dp(6), 0, dp(6))
        parent.addView(this)
    }
    private fun button(text: String, parent: LinearLayout = column, primary: Boolean = false, action: () -> Unit) =
        Button(this).apply {
            this.text = text
            isAllCaps = false
            minHeight = dp(48)
            if (primary) {
                backgroundTintList = ColorStateList.valueOf(getColor(R.color.widget_action))
                setTextColor(getColor(R.color.widget_on_action))
            }
            setOnClickListener { action() }
            parent.addView(this)
        }

    private fun spinner(title: String, parent: LinearLayout = column) = Spinner(this).apply {
        id = View.generateViewId()
        label(title, parent = parent).labelFor = id
        minimumHeight = dp(48)
        parent.addView(this)
    }
    private fun select(view: Spinner, items: List<String>) {
        view.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_item, items).apply {
            setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        }
    }
    private fun field(title: String, limit: Int, type: Int, parent: LinearLayout = column) = EditText(this).apply {
        id = View.generateViewId()
        label(title, parent = parent).labelFor = id
        inputType = type
        filters = arrayOf(InputFilter.LengthFilter(limit))
        minHeight = dp(48)
        parent.addView(this)
    }
    private fun observe(view: View, listener: () -> Unit) {
        when (view) {
            is EditText -> view.addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = listener()
                override fun afterTextChanged(s: android.text.Editable?) = Unit
            })
            is Spinner -> view.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(p: AdapterView<*>?, view: View?, position: Int, id: Long) = listener()
                override fun onNothingSelected(p: AdapterView<*>?) = Unit
            }
        }
    }

    private fun renderEntry(id: String) {
        draftId = id
        root("Quick Add", "Save to this device first. My Wallet syncs when the server is reachable.")
        val scope = session
        val owner = store.owner
        if (scope == null || owner == null || store.token == null) {
            label("Pair My Wallet to record expenses on this device.")
            button("Open pairing settings") { startActivity(Intent(this, MainActivity::class.java)); finish() }
            return
        }
        val unit = store.accountCurrency
        val cached = store.snapshot()?.optJSONArray("categories")
        val labels = (0 until (cached?.length() ?: 0)).mapNotNull { i ->
            cached?.optJSONObject(i)?.let { Label(it.getString("_id"), it.getString("name"), it.getString("type")) }
        }
        val amount = field("Amount · $unit", 18, InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL)
        val direction = spinner("Entry type")
        select(direction, listOf("Expense", "Income"))
        direction.setSelection(if (intent.getStringExtra("mode") == "income") 1 else 0)
        val category = spinner("Category")
        var choices = emptyList<Label>()
        val suggestion = label("")
        var suggested: String? = null
        var lastRequest: Runnable? = null
        var revision = 0
        val details = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
        button("Optional details") { details.visibility = if (details.visibility == View.VISIBLE) View.GONE else View.VISIBLE }
        column.addView(details)
        val merchant = field("Merchant", 100, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES, details)
        val note = field("Notes", 1000, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE, details)
        val method = spinner("Payment method", details)
        val methods = listOf("cash", "UPI", "card", "bank transfer", "other")
        select(method, listOf("Cash", "UPI", "Card", "Bank transfer", "Other"))
        val date = Calendar.getInstance()
        val format = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT)
        var editedDate = false
        label("Transaction date and time", parent = details)
        button(format.format(date.time), details) {
            DatePickerDialog(this, { _, year, month, day ->
                date.set(year, month, day)
                TimePickerDialog(this, { _, hour, minute ->
                    date.set(Calendar.HOUR_OF_DAY, hour)
                    date.set(Calendar.MINUTE, minute)
                    date.set(Calendar.SECOND, 0)
                    date.set(Calendar.MILLISECOND, 0)
                    editedDate = true
                    (details.getChildAt(details.childCount - 1) as Button).text = format.format(date.time)
                }, date.get(Calendar.HOUR_OF_DAY), date.get(Calendar.MINUTE), true).show()
            }, date.get(Calendar.YEAR), date.get(Calendar.MONTH), date.get(Calendar.DAY_OF_MONTH)).show()
        }

        fun type() = if (direction.selectedItemPosition == 1) "income" else "expense"
        fun predict() {
            lastRequest?.let(handler::removeCallbacks)
            val enteredMerchant = merchant.text.toString().trim()
            val enteredNote = note.text.toString().trim()
            val generation = ++revision
            suggested = null
            suggestion.text = ""
            if (type() != "expense" || (enteredMerchant.isEmpty() && enteredNote.isEmpty())) return
            val api = TrackerApi.from(store) ?: return
            val args = JSONObject().put("merchant", enteredMerchant).put("description", enteredNote)
                .put("currency", unit).put("amount", (QuickEntry.minor(amount.text.toString(), unit) ?: 0) /
                    Math.pow(10.0, java.util.Currency.getInstance(unit).defaultFractionDigits.toDouble()))
                .put("method", methods.getOrElse(method.selectedItemPosition) { "cash" })
            val request = Runnable {
                Thread {
                    val result = runCatching { api.call("/widget/suggest", "POST", args) }.getOrNull()
                    handler.post {
                        if (generation != revision || isFinishing || isDestroyed || store.scope != scope) return@post
                        if (result == null) {
                            suggestion.text = "Suggestion unavailable. You can use a saved category or review later."
                            return@post
                        }
                        if (result.optString("confidence") == "review") {
                            suggestion.text = "Category needs review."
                            return@post
                        }
                        suggested = result.optString("category").takeIf { it.isNotBlank() }
                        val available = choices.indexOfFirst { it.id != null && it.id == suggested }
                        if (available > 0 && category.selectedItemPosition == 0) category.setSelection(available)
                        suggestion.text = "Suggested: " + result.optString("name")
                    }
                }.start()
            }
            lastRequest = request
            handler.postDelayed(request, 500)
        }

        fun categories() {
            choices = listOf(Label(null, "Uncategorized · review later", type())) + labels.filter { it.type == type() }
            select(category, choices.map { it.name })
        }
        categories()
        observe(direction) { categories(); predict() }
        observe(merchant, ::predict)
        observe(note, ::predict)
        observe(method, ::predict)
        if (cached == null) label("Categories are waiting for their first sync. You can save now and review later.")
        val save = button("Save", primary = true) {
            if (saving) return@button
            val minor = QuickEntry.minor(amount.text.toString(), unit)
            if (minor == null) {
                amount.error = "Enter a positive amount in $unit with the correct decimal places."
                return@button
            }
            val now = System.currentTimeMillis()
            val chosen = choices.getOrNull(category.selectedItemPosition)?.id
            val draft = JSONObject().put("clientId", id).put("owner", owner).put("amountMinor", minor)
                .put("currency", unit).put("type", type()).put("date", if (editedDate) date.timeInMillis else now)
                .put("createdAt", now).put("merchant", merchant.text.toString().trim()).put("note", note.text.toString().trim())
                .put("paymentMethod", methods.getOrElse(method.selectedItemPosition) { "cash" })
                .put("category", chosen ?: JSONObject.NULL)
            if (chosen != null && suggested != null && chosen != suggested) draft.put("suggestedCategory", suggested)
            saving = true
            Thread {
                val stored = runCatching { store.saveDraft(draft, scope) }.getOrDefault(false)
                if (stored) {
                    runCatching { WalletSync.enqueue(applicationContext) }
                    runCatching { QuickAddWidget.refresh(applicationContext) }
                }
                runOnUiThread {
                    saving = false
                    if (isDestroyed || isFinishing) return@runOnUiThread
                    Toast.makeText(this, if (stored) "Saved on this device" else
                        "Could not save. Check pairing or clear failed drafts.", Toast.LENGTH_LONG).show()
                    if (stored) finish()
                }
            }.start()
        }
        save.contentDescription = "Save transaction"
        button("Cancel") { if (!saving) finish() }
    }

    private var lastQueue = ""
    private fun renderQueue() {
        val rows = runCatching { store.drafts() }.getOrDefault(emptyList()).reversed()
        val paired = runCatching { store.token != null }.getOrDefault(false)
        val key = rows.toString() + paired
        if (lastQueue == key && ::column.isInitialized) return
        lastQueue = key
        root("Quick Add sync", "Pending entries sync automatically with the paired wallet.")
        if (!paired) button("Open pairing settings") { startActivity(Intent(this, MainActivity::class.java)); finish() }
        if (rows.isEmpty()) label("No entries for the current device pairing.")
        if (paired) button("Retry sync") {
            store.retryDrafts()
            WalletSync.enqueue(this)
            QuickAddWidget.refresh(this)
        }
        val scope = store.scope
        for (row in rows) {
            val status = when (row.optString("syncState")) {
                "synced" -> "Synchronized"
                "syncing" -> "Synchronizing or waiting to retry"
                "failed" -> "Failed · retry required"
                "auth" -> "Authentication required"
                else -> if (paired) "Pending synchronization" else "Authentication required"
            }
            val details = if (paired && row.has("amountMinor")) walletMoney(row.getLong("amountMinor"), row.getString("currency")) + " · " else ""
            label(details + status)
            if (paired && scope != null && row.optString("syncState") == "failed") {
                button("Discard failed entry") {
                    AlertDialog.Builder(this).setTitle("Discard this unsynchronized entry?")
                        .setNegativeButton("Cancel", null).setPositiveButton("Discard") { _, _ ->
                            store.discardFailedDraft(row.getString("clientId"), scope)
                            QuickAddWidget.refresh(this)
                            renderQueue()
                        }.show()
                }
            }
        }
        button("Close") { finish() }
    }
}
