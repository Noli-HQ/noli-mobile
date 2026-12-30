package codes.noli.mobile.mesh

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress

class LanDiscoveryUnitTest {
  @Test
  fun parseAttributesValidatesVersionTagAndPairingFlag() {
    val closed =
      LanDiscovery.parseAttributes(
        mapOf(
          "v" to "1".toByteArray(),
          "t" to "0123456789abcdef".toByteArray(),
          "p" to "0".toByteArray(),
        ),
      )
    assertEquals("0123456789abcdef" to false, closed)

    val open =
      LanDiscovery.parseAttributes(
        mapOf(
          "v" to "1".toByteArray(),
          "t" to "ABCDEF0123456789".toByteArray(),
          "p" to "1".toByteArray(),
        ),
      )
    assertEquals("abcdef0123456789" to true, open)

    assertNull(
      LanDiscovery.parseAttributes(
        mapOf("v" to "2".toByteArray(), "t" to "0123456789abcdef".toByteArray(), "p" to "0".toByteArray()),
      ),
    )
    assertNull(
      LanDiscovery.parseAttributes(
        mapOf("v" to "1".toByteArray(), "t" to "short".toByteArray(), "p" to "0".toByteArray()),
      ),
    )
    assertNull(
      LanDiscovery.parseAttributes(
        mapOf("v" to "1".toByteArray(), "t" to "0123456789abcdef".toByteArray(), "p" to "2".toByteArray()),
      ),
    )
  }

  @Test
  fun matchesServiceNameEnforcesPrefixAndHexLength() {
    assertTrue(LanDiscovery.matchesServiceName("noli-0123456789abcdef"))
    assertFalse(LanDiscovery.matchesServiceName("noli-0123456789ABCDEF"))
    assertFalse(LanDiscovery.matchesServiceName("other-0123456789abcdef"))
    assertFalse(LanDiscovery.matchesServiceName("noli-0123"))
  }

  @Test
  fun rfc1918FilteringRejectsNonPrivateAndIPv6() {
    assertEquals("10.0.0.5", LanDiscovery.rfc1918IPv4(InetAddress.getByName("10.0.0.5")))
    assertEquals("172.16.4.9", LanDiscovery.rfc1918IPv4(InetAddress.getByName("172.16.4.9")))
    assertEquals("172.31.255.1", LanDiscovery.rfc1918IPv4(InetAddress.getByName("172.31.255.1")))
    assertEquals("192.168.1.42", LanDiscovery.rfc1918IPv4(InetAddress.getByName("192.168.1.42")))

    for (blocked in listOf("127.0.0.1", "169.254.1.1", "100.64.0.1", "172.15.0.1", "172.32.0.1", "8.8.8.8", "::1")) {
      assertNull(blocked, LanDiscovery.rfc1918IPv4(InetAddress.getByName(blocked)))
    }
  }

  @Test
  fun selectPreferredLocalNetworkPrefersEthernetAndSurvivesHandoff() {
    val map = linkedMapOf(
      "wifi-old" to LocalTransportKind.WIFI,
      "wifi-new" to LocalTransportKind.WIFI,
    )
    assertEquals("wifi-old", NetworkReporter.selectPreferredLocalNetwork(map))
    map.remove("wifi-old")
    assertEquals("wifi-new", NetworkReporter.selectPreferredLocalNetwork(map))
    map["eth0"] = LocalTransportKind.ETHERNET
    assertEquals("eth0", NetworkReporter.selectPreferredLocalNetwork(map))
    map.remove("eth0")
    assertEquals("wifi-new", NetworkReporter.selectPreferredLocalNetwork(map))
  }

  @Test
  fun encodeSnapshotIsDeterministicAndBounded() {
    val json =
      LanDiscovery.encodeSnapshot(
        listOf(
          LanPeerSnapshot("bbbbbbbbbbbbbbbb", true, listOf("192.168.1.20:7443", "10.0.0.2:7443")),
          LanPeerSnapshot("aaaaaaaaaaaaaaaa", false, listOf("192.168.1.10:7443")),
        ),
      )
    assertEquals(
      """[{"addrs":["192.168.1.10:7443"],"pairing_open":false,"tag":"aaaaaaaaaaaaaaaa"},{"addrs":["10.0.0.2:7443","192.168.1.20:7443"],"pairing_open":true,"tag":"bbbbbbbbbbbbbbbb"}]""",
      json,
    )
  }

  @Test
  fun api34LateUnregisterDoesNotRemoveReplacementCallback() {
    val sm = LanDiscoveryStateMachine<String>()
    val gen = sm.beginSession(newSessionGen = 1L)
    val oldCb = Any()
    val newCb = Any()
    val name = "noli-0123456789abcdef"

    assertTrue(sm.registerApi34Token(name, oldCb))
    val (removed, _) = sm.onDiscoveryServiceLost(gen, name)
    assertSame(oldCb, removed)

    // Service rapidly reappears with a new callback before oldCb.onServiceInfoCallbackUnregistered runs.
    assertTrue(sm.registerApi34Token(name, newCb))
    assertFalse(sm.removeApi34TokenIfMatches(name, oldCb))

    // Late update from oldCb is ignored; update from newCb is accepted.
    assertFalse(sm.onApi34ServiceUpdated(gen, name, oldCb, "0123456789abcdef" to false, 7443, listOf("192.168.1.2")))
    assertTrue(sm.onApi34ServiceUpdated(gen, name, newCb, "0123456789abcdef" to true, 7443, listOf("192.168.1.9")))
    assertEquals(1, sm.buildSnapshotEntries().size)

    // stop/clearSession still sees newCb so it gets unregistered cleanly on suspend!
    val tokensToUnregister = sm.clearSession()
    assertEquals(listOf(newCb), tokensToUnregister)
  }

  @Test
  fun api34EmptyIpsOrInvalidPortEvictsCachedCandidate() {
    val sm = LanDiscoveryStateMachine<String>()
    val gen = sm.beginSession(newSessionGen = 1L)
    val cb = Any()
    val name = "noli-0123456789abcdef"

    assertTrue(sm.registerApi34Token(name, cb))
    assertTrue(sm.onApi34ServiceUpdated(gen, name, cb, "0123456789abcdef" to false, 7443, listOf("192.168.1.5")))
    assertEquals(1, sm.buildSnapshotEntries().size)

    // Losing its RFC 1918 IP removes the stale candidate immediately.
    assertTrue(sm.onApi34ServiceUpdated(gen, name, cb, "0123456789abcdef" to false, 7443, emptyList()))
    assertTrue(sm.buildSnapshotEntries().isEmpty())
  }

  @Test
  fun legacyServiceLossPreventsInFlightResolveFromResurrectingCandidate() {
    val sm = LanDiscoveryStateMachine<String>()
    val gen = sm.beginSession(newSessionGen = 1L)
    val name = "noli-0123456789abcdef"

    assertTrue(sm.onLegacyServiceFound(gen, name, "info-v1"))
    val item = sm.dequeueNextLegacyResolve()
    assertNotNull(item)

    // Service disappears while resolveService is still in flight.
    sm.onDiscoveryServiceLost(gen, name)

    // Late onServiceResolved for v1 must NOT resurrect the lost candidate.
    assertFalse(sm.completeLegacyResolve(name, "0123456789abcdef" to true, 7443, "192.168.1.10"))
    assertTrue(sm.buildSnapshotEntries().isEmpty())
  }

  @Test
  fun legacySingleFlightHoldsAcrossGenerationsAndManualRefreshPicksUpPairingOpen() {
    val sm = LanDiscoveryStateMachine<String>()
    val gen1 = sm.beginSession(newSessionGen = 1L)
    val name = "noli-0123456789abcdef"

    assertTrue(sm.onLegacyServiceFound(gen1, name, "info-1"))
    val first = sm.dequeueNextLegacyResolve()
    assertNotNull(first)
    sm.markLegacyResolveStalled()

    // Rapid background/foreground starts gen2 while gen1's native resolve is still outstanding.
    val gen2 = sm.beginSession(newSessionGen = 2L)
    assertTrue(sm.onLegacyServiceFound(gen2, name, "info-2"))
    // Must not issue an overlapping resolve while gen1 is still in flight!
    assertNull(sm.dequeueNextLegacyResolve())

    // Once the stalled gen1 callback finishes, gen1's result is discarded and gen2 proceeds.
    assertFalse(sm.completeLegacyResolve(name, "0123456789abcdef" to false, 7443, "192.168.1.1"))
    val second = sm.dequeueNextLegacyResolve()
    assertNotNull(second)
    assertEquals(2L, second!!.sessionGen)
    assertTrue(sm.completeLegacyResolve(name, "0123456789abcdef" to false, 7443, "192.168.1.2"))
    assertEquals(false, sm.buildSnapshotEntries().single().pairingOpen)

    // Desktop flips p=0 -> p=1 under the same service name; manual discoverLan refreshes it.
    assertEquals(1, sm.enqueueLegacyRefresh())
    val refreshed = sm.dequeueNextLegacyResolve()
    assertNotNull(refreshed)
    assertTrue(sm.completeLegacyResolve(name, "0123456789abcdef" to true, 7443, "192.168.1.2"))
    assertEquals(true, sm.buildSnapshotEntries().single().pairingOpen)
  }
}
