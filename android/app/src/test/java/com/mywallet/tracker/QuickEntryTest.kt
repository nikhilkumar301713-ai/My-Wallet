package com.mywallet.tracker

import org.junit.Assert.*
import org.junit.Test
import java.time.Instant

class QuickEntryTest {
    @Test fun integerMinorUnitsFollowCurrencyPrecision() {
        assertEquals(123450L, QuickEntry.minor("1234.50", "INR"))
        assertEquals(1234L, QuickEntry.minor("12,34", "EUR"))
        assertEquals(1234L, QuickEntry.minor("1234", "JPY"))
        assertEquals(12345L, QuickEntry.minor("12.345", "KWD"))
        assertEquals(1L, QuickEntry.minor("0.01", "USD"))
        for (value in listOf("", "0", "-1", "1e3", "1,234.5", "0.001", "10000000000000")) {
            assertNull(QuickEntry.minor(value, "INR"))
        }
        assertNull(QuickEntry.minor("5.01", "JPY"))
    }

    @Test fun interruptedRequestsAndAuthReconnectionRemainRetryable() {
        for (state in listOf("syncing", "auth", "pending")) assertTrue(QuickEntry.retryable(state))
        assertFalse(QuickEntry.retryable("failed"))
        assertFalse(QuickEntry.retryable("synced"))
        assertEquals("auth", QuickEntry.uploadFailure(401))
        assertEquals("failed", QuickEntry.uploadFailure(409))
        assertEquals("pending", QuickEntry.uploadFailure(429))
        assertEquals("pending", QuickEntry.uploadFailure(503))
    }

    @Test fun widgetSizingPrivacyAndStaleness() {
        assertTrue(QuickEntry.expanded(230, 188))
        assertFalse(QuickEntry.expanded(230, 187))
        assertFalse(QuickEntry.expanded(180, 250))
        assertFalse(QuickEntry.visibleAmounts(true, true, true))
        assertFalse(QuickEntry.visibleAmounts(false, false, true))
        assertFalse(QuickEntry.visibleAmounts(true, false, false))
        assertTrue(QuickEntry.visibleAmounts(true, false, true))
        val midnight = Instant.parse("2025-01-01T18:30:00Z").toEpochMilli()
        assertFalse(QuickEntry.stale(midnight - 2000, midnight - 1))
        assertTrue(QuickEntry.stale(midnight - 1, midnight))
    }
}
