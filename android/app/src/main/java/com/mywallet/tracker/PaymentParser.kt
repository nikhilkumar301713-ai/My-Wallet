package com.mywallet.tracker

import java.math.BigDecimal
import java.security.MessageDigest
import java.text.Normalizer
import java.util.Locale

internal data class Payment(
    val eventId: String,
    val packageName: String,
    val observedAt: Long,
    val status: String,
    val amountMinor: Long?,
    val merchant: String,
    val reference: String,
)

internal object PaymentParser {
    private const val GOOGLE_PAY = "com.google.android.apps.nbu.paisa.user"
    private const val PHONE_PE = "com.phonepe.app"
    private const val PAYTM = "net.one97.paytm"
    private const val BHIM = "in.org.npci.upiapp"

    val apps = linkedMapOf(GOOGLE_PAY to "Google Pay", PHONE_PE to "PhonePe", PAYTM to "Paytm", BHIM to "BHIM")
    private val amount = Regex("""(?:₹|INR\b|Rs\.?(?=\s|\d))\s*((?:\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?!\d|[,.]\d)""", RegexOption.IGNORE_CASE)
    private val reference = Regex("""(?:UPI\s+(?:transaction\s+)?(?:ref(?:erence)?|txn|id)|UTR|RRN|ref(?:erence)?(?:\s+(?:no|id))?)\s*[:#.-]?\s*([A-Z0-9]{8,40})\b""",
        RegexOption.IGNORE_CASE)
    private val secret = Regex("""\b(otp|cvv|password|pin|verification code)\b""", RegexOption.IGNORE_CASE)
    private val inbound = Regex("""\b(received|credited|collect request|requested|payment request|request money|approve|authori[sz]e|reminder|due|cashback|offer|reward|refund initiated)\b""")
    private val outgoing = Regex("""\b(paid|sent|debited|payment (?:to|successful|of)|transaction (?:to|successful))\b""")
    private val statuses = linkedMapOf(
        "reversed" to Regex("""\b(revers(?:ed|al))\b"""),
        "refunded" to Regex("""\b(refund(?:ed)?|money back)\b"""),
        "failed" to Regex("""\b(failed|declined|unsuccessful|not (?:paid|sent|successful)|could not|cancelled|canceled)\b"""),
        "pending" to Regex("""\b(pending|processing|in progress|initiated|awaiting)\b"""),
    )
    private val successByApp = mapOf(
        GOOGLE_PAY to Regex("""\b(paid|sent|payment successful|successfully paid|successfully sent)\b"""),
        PHONE_PE to Regex("""\b(paid|sent|payment successful|successful payment|successfully (?:paid|sent)|payment of .{1,40} successful)\b"""),
        PAYTM to Regex("""\b(paid|sent|payment successful|successfully (?:paid|sent|debited)|payment of .{1,40} successful)\b"""),
        BHIM to Regex("""\b(paid|sent|payment successful|transaction successful|successfully (?:paid|sent|debited))\b"""),
    )
    private val recipient = Regex(
        """\b(?:paid|sent|payment|transfer|transaction|debited)\b.{0,80}?\bto\s+(.+?)(?=\s+(?:on|from|via|using|with|for|UPI|UTR|RRN|ref(?:erence)?|successfully)\b|\s*[.;!|]|\s+₹|$)""",
        RegexOption.IGNORE_CASE,
    )
    private val sensitiveDigits = Regex("""(?:\d[\s-]*){12,}""")

    fun parse(packageName: String, key: String, postTime: Long, fields: List<String>): Payment? {
        val success = successByApp[packageName] ?: return null
        val text = fields.map { Normalizer.normalize(it, Normalizer.Form.NFKC).trim().replace(Regex("""\s+"""), " ") }
            .filter { it.isNotBlank() }.distinct().joinToString(" | ").take(1600)
        if (secret.containsMatchIn(text)) return null
        val lower = text.lowercase(Locale.ROOT)
        val status = statuses.entries.firstOrNull { it.value.containsMatchIn(lower) }?.key
            ?: if (success.containsMatchIn(lower)) "successful" else return null
        if (status == "successful" && (inbound.containsMatchIn(lower) || !outgoing.containsMatchIn(lower))) return null
        val amounts = amount.findAll(text).mapNotNull {
            runCatching { BigDecimal(it.groupValues[1].replace(",", "")).movePointRight(2).longValueExact() }.getOrNull()
        }.distinct().toList()
        val amountMinor = amounts.singleOrNull()
        if (status == "successful" && (amountMinor == null || amountMinor !in 1..100_000_000_000L)) return null
        if (amountMinor == null && !outgoing.containsMatchIn(lower)) return null
        val merchant = recipient.find(text)?.groupValues?.get(1)?.trim()?.take(100).orEmpty()
            .takeUnless { sensitiveDigits.containsMatchIn(it) || it.contains("@") }.orEmpty()
        val ref = reference.find(text)?.groupValues?.get(1)?.uppercase(Locale.ROOT)
            ?.takeUnless { Regex("""\d{13,19}""").matches(it) }.orEmpty()
        val identity = sha256(listOf(packageName, key, postTime, status).joinToString("|"))
        return Payment(identity, packageName, postTime, status, amountMinor, merchant, ref)
    }

    fun sha256(value: String): String = MessageDigest.getInstance("SHA-256")
        .digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
}
