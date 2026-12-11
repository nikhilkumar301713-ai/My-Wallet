package com.mywallet.tracker

import java.math.BigDecimal
import java.time.Instant
import java.time.ZoneId
import java.util.Currency

internal object QuickEntry {
    private const val ceiling = 100_000_000_000L

    fun minor(input: String, currency: String): Long? = runCatching {
        val text = input.trim().replace(',', '.')
        require(text.matches(Regex("[0-9]{1,15}(\\.[0-9]{1,8})?")))
        val digits = Currency.getInstance(currency).defaultFractionDigits
        require(digits >= 0)
        val amount = BigDecimal(text)
        require(amount.scale() <= digits)
        amount.movePointRight(digits).longValueExact().also { require(it in 1..ceiling) }
    }.getOrNull()

    fun retryable(status: String) = status in setOf("pending", "syncing", "auth")
    fun uploadFailure(http: Int) = when (http) {
        401, 403 -> "auth"
        400, 409, 422 -> "failed"
        else -> "pending"
    }
    fun expanded(width: Int, height: Int) = width >= 230 && height >= 188
    fun stale(at: Long, now: Long): Boolean {
        val zone = ZoneId.of("Asia/Kolkata")
        return at <= 0 || now - at >= 8 * 60 * 60 * 1000 ||
            Instant.ofEpochMilli(at).atZone(zone).toLocalDate() != Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    }
    fun visibleAmounts(paired: Boolean, private: Boolean, cached: Boolean) = paired && !private && cached
}
