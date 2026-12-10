package com.mywallet.tracker

import org.junit.Assert.*
import org.junit.Test

class PaymentParserTest {
    private val apps = PaymentParser.apps.keys.toList()
    private fun parse(text: String, app: String = apps.first(), key: String = "fixture", at: Long = 10) =
        PaymentParser.parse(app, key, at, listOf(text))

    @Test fun parsesSyntheticFormatsAcrossAdapters() {
        val fixtures = listOf(
            "₹350.00 paid to Zomato. UPI ref: 123456789991",
            "Payment successful. INR 1,23,456.25 paid to Broadband Co.",
            "Rs. 499 paid to Netflix using UPI.",
            "Transaction successful. ₹75 sent to Metro.",
        )
        val amounts = listOf(35000L, 12345625L, 49900L, 7500L)
        for ((i, text) in fixtures.withIndex()) {
            val item = requireNotNull(parse(text, apps[i]))
            assertEquals("successful", item.status)
            assertEquals(amounts[i], item.amountMinor)
        }
        val item = requireNotNull(parse(fixtures.first()))
        assertEquals("Zomato", item.merchant)
        assertEquals("123456789991", item.reference)
    }

    @Test fun recordsStatusesWithoutCallingThemExpenses() {
        assertEquals("failed", parse("Payment failed. ₹50 to Zomato.")?.status)
        assertEquals("pending", parse("₹50 payment to Zomato pending.")?.status)
        assertEquals("refunded", parse("Refunded ₹50.")?.status)
        assertEquals("reversed", parse("Payment reversed for ₹50.")?.status)
    }

    @Test fun ignoresUnrelatedAmbiguousAndSensitiveNotifications() {
        assertNull(parse("You received ₹500 from Alice."))
        assertNull(parse("Verify your OTP 123456 for ₹999 paid to Zomato."))
        assertNull(parse("Payment request: ₹500 to Zomato."))
        assertNull(parse("₹50 paid to Zomato, balance ₹300."))
        assertNull(parse("₹50 paid to Zomato.", "com.example.unapproved"))
        assertEquals("", parse("₹50 paid.")?.merchant)
    }

    @Test fun redeliveryAndSeparateSameAmountPaymentsHaveDifferentIdentities() {
        val text = "₹50 paid to Zomato."
        assertEquals(parse(text)?.eventId, parse(text)?.eventId)
        assertNotEquals(parse(text)?.eventId, parse(text, at = 11)?.eventId)
        assertNotEquals(parse(text)?.eventId, parse(text, key = "other")?.eventId)
    }
}
