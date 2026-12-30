package codes.noli.mobile.mesh

import android.content.Context
import android.content.pm.PackageManager
import android.net.Network
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import androidx.core.content.ContextCompat
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit

internal data class LanPeerSnapshot(
  val tag: String,
  val pairingOpen: Boolean,
  val addrs: List<String>
)

internal data class LanCandidate(
  val serviceName: String,
  val tag: String,
  val pairingOpen: Boolean,
  val port: Int,
  val ips: List<String>
)

internal data class QueuedLegacyService<S>(
  val generation: Long,
  val sessionGen: Long,
  val serviceName: String,
  val serviceVersion: Long,
  val serviceInfo: S
)

/**
 * Pure JVM-testable state machine for Android LAN mDNS discovery lifecycle:
 * - generation & sessionGen fencing
 * - API 34+ callback-identity protection (prevents late unregister/failure from removing newer registrations)
 * - API 26–33 cross-generation single-flight guard, service-loss invalidation, and manual p=0->1 refresh
 */
internal class LanDiscoveryStateMachine<S> {
  var generation: Long = 0L
    private set
  var sessionGen: Long = 0L
    private set

  private val candidates = LinkedHashMap<String, LanCandidate>()
  private val api34Tokens = LinkedHashMap<String, Any>()
  private val legacyVersions = HashMap<String, Long>()
  private val legacyFoundServices = LinkedHashMap<String, S>()
  private val legacyQueue = ArrayDeque<QueuedLegacyService<S>>()

  var legacyResolveInFlight: Boolean = false
    private set
  var legacyResolveStalled: Boolean = false
    private set
  private var activeLegacy: QueuedLegacyService<S>? = null

  fun beginSession(newSessionGen: Long): Long {
    clearSession()
    generation += 1L
    sessionGen = newSessionGen
    return generation
  }

  /** Clears active session state and bumps generation; preserves cross-generation single-flight guard. */
  fun clearSession(): List<Any> {
    generation += 1L
    val tokens = api34Tokens.values.toList()
    api34Tokens.clear()
    candidates.clear()
    legacyVersions.clear()
    legacyFoundServices.clear()
    legacyQueue.clear()
    return tokens
  }

  fun canRegisterApi34(name: String): Boolean =
    !api34Tokens.containsKey(name) && api34Tokens.size < LanDiscovery.MAX_CANDIDATES

  fun registerApi34Token(name: String, token: Any): Boolean {
    if (!canRegisterApi34(name)) return false
    api34Tokens[name] = token
    return true
  }

  /** Removes the stored API 34+ token only when it is identical (`===`) to [token]. */
  fun removeApi34TokenIfMatches(name: String, token: Any): Boolean {
    if (api34Tokens[name] === token) {
      api34Tokens.remove(name)
      return true
    }
    return false
  }

  fun onApi34ServiceUpdated(
    gen: Long,
    name: String,
    token: Any,
    parsed: Pair<String, Boolean>?,
    port: Int,
    ips: List<String>
  ): Boolean {
    if (gen != generation || api34Tokens[name] !== token) return false
    if (parsed == null || port !in 1..65535 || ips.isEmpty()) {
      return candidates.remove(name) != null
    }
    candidates[name] = LanCandidate(name, parsed.first, parsed.second, port, ips)
    return true
  }

  fun onApi34ServiceLost(gen: Long, name: String, token: Any): Boolean {
    if (gen != generation || api34Tokens[name] !== token) return false
    return candidates.remove(name) != null
  }

  /** Handles DiscoveryListener.onServiceLost; returns any API 34+ token to unregister and whether snapshot changed. */
  fun onDiscoveryServiceLost(gen: Long, name: String): Pair<Any?, Boolean> {
    if (gen != generation) return null to false
    val removedToken = api34Tokens.remove(name)
    legacyVersions[name] = (legacyVersions[name] ?: 0L) + 1L
    legacyFoundServices.remove(name)
    legacyQueue.removeAll { it.serviceName == name }
    val removedCandidate = candidates.remove(name) != null
    return removedToken to removedCandidate
  }

  fun onLegacyServiceFound(gen: Long, name: String, serviceInfo: S): Boolean {
    if (gen != generation) return false
    if (!LanDiscovery.matchesServiceName(name)) return false
    if (!legacyFoundServices.containsKey(name) && legacyFoundServices.size >= LanDiscovery.MAX_CANDIDATES) {
      return false
    }
    val version = (legacyVersions[name] ?: 0L) + 1L
    legacyVersions[name] = version
    legacyFoundServices[name] = serviceInfo
    legacyQueue.removeAll { it.serviceName == name }
    if (legacyQueue.size >= LanDiscovery.MAX_CANDIDATES) return false
    legacyQueue.addLast(QueuedLegacyService(gen, sessionGen, name, version, serviceInfo))
    return true
  }

  /** Re-enqueues all currently found legacy services so manual discoverLan picks up p=0 -> p=1 TXT changes. */
  fun enqueueLegacyRefresh(): Int {
    if (legacyFoundServices.isEmpty()) return 0
    var enqueued = 0
    for ((name, info) in legacyFoundServices) {
      if (legacyQueue.size >= LanDiscovery.MAX_CANDIDATES) break
      if (legacyQueue.any { it.serviceName == name }) continue
      val version = (legacyVersions[name] ?: 0L) + 1L
      legacyVersions[name] = version
      legacyQueue.addLast(QueuedLegacyService(generation, sessionGen, name, version, info))
      enqueued += 1
    }
    return enqueued
  }

  fun hasPendingLegacyWork(): Boolean = legacyResolveInFlight || legacyQueue.isNotEmpty()

  fun dequeueNextLegacyResolve(): QueuedLegacyService<S>? {
    if (legacyResolveInFlight) return null
    while (legacyQueue.isNotEmpty()) {
      val next = legacyQueue.removeFirst()
      if (next.generation != generation) continue
      if (legacyVersions[next.serviceName] != next.serviceVersion) continue
      if (!candidates.containsKey(next.serviceName) && candidates.size >= LanDiscovery.MAX_CANDIDATES) {
        return null
      }
      legacyResolveInFlight = true
      legacyResolveStalled = false
      activeLegacy = next
      return next
    }
    return null
  }

  fun markLegacyResolveStalled() {
    if (legacyResolveInFlight) {
      legacyResolveStalled = true
    }
  }

  /** Completes the active legacy resolve and returns whether the candidate map changed. */
  fun completeLegacyResolve(
    resolvedName: String?,
    parsed: Pair<String, Boolean>?,
    port: Int,
    hostIp: String?
  ): Boolean {
    val active = activeLegacy
    val stalled = legacyResolveStalled
    activeLegacy = null
    legacyResolveInFlight = false
    legacyResolveStalled = false
    if (active == null || stalled || active.generation != generation) return false
    val name = resolvedName ?: active.serviceName
    if (legacyVersions[active.serviceName] != active.serviceVersion) return false
    if (parsed == null || port !in 1..65535 || hostIp == null) {
      return candidates.remove(name) != null
    }
    candidates[name] = LanCandidate(name, parsed.first, parsed.second, port, listOf(hostIp))
    return true
  }

  fun failLegacyResolve() {
    activeLegacy = null
    legacyResolveInFlight = false
    legacyResolveStalled = false
  }

  fun buildSnapshotEntries(): List<LanPeerSnapshot> {
    val byTag = LinkedHashMap<String, Pair<Boolean, LinkedHashSet<String>>>()
    for (candidate in candidates.values) {
      val current = byTag[candidate.tag] ?: (false to LinkedHashSet())
      val pairingOpen = current.first || candidate.pairingOpen
      for (ip in candidate.ips) {
        current.second.add("$ip:${candidate.port}")
      }
      byTag[candidate.tag] = pairingOpen to current.second
    }
    return byTag.entries
      .sortedBy { it.key }
      .take(LanDiscovery.MAX_CANDIDATES)
      .mapNotNull { (tag, value) ->
        val addrs = value.second.sorted().take(LanDiscovery.MAX_ADDRS_PER_ENTRY)
        if (addrs.isEmpty()) null else LanPeerSnapshot(tag, value.first, addrs)
      }
  }
}

/**
 * Foreground, opt-in-only [NsdManager] discovery for `_noli-mesh._tcp.`.
 *
 * - Requires a non-null eligible non-VPN local [Network] (never falls back to unbound discovery).
 * - API 34+: uses `registerServiceInfoCallback` with bounded map and identity-checked
 *   `unregisterServiceInfoCallback` on loss/stop.
 * - API 33+: binds `discoverServices` to the active non-VPN Wi-Fi/Ethernet [Network].
 * - API 26–33: pre-filters `^noli-[0-9a-f]{16}$`, serializes legacy `resolveService`
 *   with a cross-generation single-flight guard + per-service version invalidation on loss,
 *   and re-resolves known services on manual `discoverLan` so `p=0 -> p=1` transitions are picked up.
 * - API 37+: dynamically checks `"android.permission.ACCESS_LOCAL_NETWORK"` only when both
 *   runtime SDK and `targetSdkVersion` are >= 37 (never declaring or requesting Location permissions).
 */
internal class LanDiscovery(
  context: Context,
  private val onSnapshot: (Long, String) -> Unit,
  private val onPermission: (String, Boolean) -> Unit,
  private val onDiscoveryStopped: (Long) -> Unit = {}
) {
  private val appContext = context.applicationContext
  private val nsdManager: NsdManager? = appContext.getSystemService(NsdManager::class.java)

  private val thread = HandlerThread("noli-mesh-lan").apply { start() }
  private val handler = Handler(thread.looper)
  private val executor = Executor { command -> handler.post(command) }

  private val state = LanDiscoveryStateMachine<NsdServiceInfo>()
  private var activeNetwork: Network? = null
  private var discoveryListener: NsdManager.DiscoveryListener? = null
  private var legacyWatchdog: Runnable? = null
  private var debounceRunnable: Runnable? = null
  private var refreshLatch: CountDownLatch? = null
  private var lastSentJson: String? = null
  private var closed = false

  /** Starts foreground LAN browsing bound to [localNetwork] under [sessionGen]. */
  fun start(sessionGen: Long, localNetwork: Network?) {
    handler.post { startOnThread(sessionGen, localNetwork) }
  }

  /** Synchronously stops browsing, unregisters callbacks, and optionally pushes `"[]"`. */
  fun stop(clearSnapshot: Boolean) {
    val latch = CountDownLatch(1)
    val posted =
      handler.post {
        try {
          stopOnThread(clearSnapshot)
        } finally {
          latch.countDown()
        }
      }
    if (posted) {
      latch.await(STOP_WAIT_SECONDS, TimeUnit.SECONDS)
    }
  }

  /**
   * Synchronously refreshes known legacy services (API 26–33) and returns the latest
   * `(sessionGen, json)` snapshot so `discoverLan` can push fresh `p=1` records before probing.
   */
  fun refreshForManualDiscovery(timeoutMs: Long = MANUAL_REFRESH_TIMEOUT_MS): Pair<Long, String>? {
    val readyLatch = CountDownLatch(1)
    var snapshotResult: Pair<Long, String>? = null
    val posted =
      handler.post {
        if (closed || discoveryListener == null) {
          readyLatch.countDown()
          return@post
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
          val enqueued = state.enqueueLegacyRefresh()
          if (enqueued > 0 || state.hasPendingLegacyWork()) {
            refreshLatch?.countDown()
            refreshLatch = readyLatch
            pumpLegacyResolveQueue()
            return@post
          }
        }
        readyLatch.countDown()
      }
    if (posted) {
      readyLatch.await(timeoutMs, TimeUnit.MILLISECONDS)
    }

    val readLatch = CountDownLatch(1)
    val readPosted =
      handler.post {
        try {
          refreshLatch = null
          if (!closed && discoveryListener != null) {
            debounceRunnable?.let { handler.removeCallbacks(it) }
            debounceRunnable = null
            val json = encodeSnapshot(state.buildSnapshotEntries())
            lastSentJson = json
            snapshotResult = state.sessionGen to json
          }
        } finally {
          readLatch.countDown()
        }
      }
    if (readPosted) {
      readLatch.await(STOP_WAIT_SECONDS, TimeUnit.SECONDS)
    }
    return snapshotResult
  }

  fun close() {
    stop(clearSnapshot = false)
    handler.post { closed = true }
    thread.quitSafely()
  }

  // --- HandlerThread-confined lifecycle ----------------------------------

  private fun startOnThread(sessionGen: Long, localNetwork: Network?) {
    if (closed) {
      onDiscoveryStopped(sessionGen)
      return
    }
    stopOnThread(clearSnapshot = false)
    val manager = nsdManager ?: run {
      onDiscoveryStopped(sessionGen)
      onPermission("unavailable", false)
      return
    }
    if (localNetwork == null) {
      onDiscoveryStopped(sessionGen)
      return
    }
    if (!hasLocalNetworkPermission()) {
      onDiscoveryStopped(sessionGen)
      onPermission("denied", true)
      return
    }

    val currentGen = state.beginSession(sessionGen)
    activeNetwork = localNetwork
    lastSentJson = null

    val listener =
      object : NsdManager.DiscoveryListener {
        override fun onDiscoveryStarted(regType: String) {
          handler.post {
            if (state.generation == currentGen) onPermission("granted", false)
          }
        }

        override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
          handler.post {
            if (state.generation == currentGen) {
              stopOnThread(clearSnapshot = true)
              onDiscoveryStopped(sessionGen)
            }
          }
        }

        override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {
          // Teardown is best-effort.
        }

        override fun onDiscoveryStopped(serviceType: String) {
          // Handled via stopOnThread.
        }

        override fun onServiceFound(serviceInfo: NsdServiceInfo) {
          handler.post {
            if (state.generation == currentGen) handleServiceFound(serviceInfo, currentGen)
          }
        }

        override fun onServiceLost(serviceInfo: NsdServiceInfo) {
          handler.post {
            if (state.generation == currentGen) handleServiceLost(serviceInfo, currentGen)
          }
        }
      }

    discoveryListener = listener
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        manager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, localNetwork, executor, listener)
      } else {
        // Platform limitation (API 26–32): NsdManager only exposes the unbound overload; we still
        // gate startup on non-null non-VPN Wi-Fi/Ethernet `localNetwork` above.
        @Suppress("DEPRECATION")
        manager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
      }
    } catch (denied: SecurityException) {
      discoveryListener = null
      state.clearSession()
      onDiscoveryStopped(sessionGen)
      onPermission("denied", true)
    } catch (ignored: IllegalArgumentException) {
      discoveryListener = null
      state.clearSession()
      onDiscoveryStopped(sessionGen)
    }
  }

  private fun stopOnThread(clearSnapshot: Boolean) {
    val prevSessionGen = state.sessionGen
    val tokens = state.clearSession()
    debounceRunnable?.let { handler.removeCallbacks(it) }
    debounceRunnable = null
    legacyWatchdog?.let { handler.removeCallbacks(it) }
    legacyWatchdog = null
    refreshLatch?.countDown()
    refreshLatch = null

    val manager = nsdManager
    discoveryListener?.let { listener ->
      discoveryListener = null
      try {
        manager?.stopServiceDiscovery(listener)
      } catch (ignored: IllegalArgumentException) {
        // Already stopped.
      }
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && manager != null) {
      for (token in tokens) {
        val callback = token as? NsdManager.ServiceInfoCallback ?: continue
        try {
          manager.unregisterServiceInfoCallback(callback)
        } catch (ignored: IllegalArgumentException) {
          // Already unregistered.
        }
      }
    }
    activeNetwork = null

    if (clearSnapshot) {
      lastSentJson = "[]"
      onSnapshot(prevSessionGen, "[]")
    }
  }

  private fun handleServiceFound(serviceInfo: NsdServiceInfo, currentGen: Long) {
    val name = serviceInfo.serviceName ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      registerApi34Service(serviceInfo, name, currentGen)
    } else {
      if (state.onLegacyServiceFound(currentGen, name, serviceInfo)) {
        pumpLegacyResolveQueue()
      }
    }
  }

  private fun handleServiceLost(serviceInfo: NsdServiceInfo, currentGen: Long) {
    val name = serviceInfo.serviceName ?: return
    val (removedToken, changed) = state.onDiscoveryServiceLost(currentGen, name)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      val callback = removedToken as? NsdManager.ServiceInfoCallback
      if (callback != null) {
        try {
          nsdManager?.unregisterServiceInfoCallback(callback)
        } catch (ignored: IllegalArgumentException) {
          // Already unregistered.
        }
      }
    }
    if (changed) {
      scheduleFlush(currentGen, state.sessionGen)
    }
  }

  private fun registerApi34Service(
    serviceInfo: NsdServiceInfo,
    name: String,
    currentGen: Long
  ) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
    val manager = nsdManager ?: return
    if (!state.canRegisterApi34(name)) return
    val currentSessionGen = state.sessionGen

    val callback =
      object : NsdManager.ServiceInfoCallback {
        override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {
          state.removeApi34TokenIfMatches(name, this)
        }

        override fun onServiceUpdated(updated: NsdServiceInfo) {
          val parsed = parseAttributes(updated.attributes)
          val ips = extractRfc1918IPv4s(updated.hostAddresses)
          if (state.onApi34ServiceUpdated(currentGen, name, this, parsed, updated.port, ips)) {
            scheduleFlush(currentGen, currentSessionGen)
          }
        }

        override fun onServiceLost() {
          if (state.onApi34ServiceLost(currentGen, name, this)) {
            scheduleFlush(currentGen, currentSessionGen)
          }
        }

        override fun onServiceInfoCallbackUnregistered() {
          state.removeApi34TokenIfMatches(name, this)
        }
      }

    if (!state.registerApi34Token(name, callback)) return
    try {
      manager.registerServiceInfoCallback(serviceInfo, executor, callback)
    } catch (ignored: IllegalArgumentException) {
      state.removeApi34TokenIfMatches(name, callback)
    }
  }

  private fun pumpLegacyResolveQueue() {
    val manager = nsdManager ?: return
    val next = state.dequeueNextLegacyResolve()
    if (next == null) {
      if (!state.hasPendingLegacyWork()) {
        refreshLatch?.countDown()
        refreshLatch = null
      }
      return
    }

    val watchdog =
      Runnable {
        state.markLegacyResolveStalled()
      }
    legacyWatchdog = watchdog
    handler.postDelayed(watchdog, RESOLVE_TIMEOUT_MS)

    @Suppress("DEPRECATION")
    manager.resolveService(
      next.serviceInfo,
      object : NsdManager.ResolveListener {
        override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
          handler.post {
            state.failLegacyResolve()
            finishLegacyResolve()
          }
        }

        override fun onServiceResolved(resolved: NsdServiceInfo) {
          handler.post {
            val parsed = parseAttributes(resolved.attributes)
            @Suppress("DEPRECATION")
            val hostIp = resolved.host?.let { rfc1918IPv4(it) }
            val changed =
              state.completeLegacyResolve(
                resolvedName = resolved.serviceName,
                parsed = parsed,
                port = resolved.port,
                hostIp = hostIp
              )
            if (changed) {
              scheduleFlush(next.generation, next.sessionGen)
            }
            finishLegacyResolve()
          }
        }
      },
    )
  }

  private fun finishLegacyResolve() {
    legacyWatchdog?.let { handler.removeCallbacks(it) }
    legacyWatchdog = null
    pumpLegacyResolveQueue()
  }

  private fun scheduleFlush(currentGen: Long, currentSessionGen: Long) {
    debounceRunnable?.let { handler.removeCallbacks(it) }
    val runnable =
      Runnable {
        if (state.generation != currentGen) return@Runnable
        debounceRunnable = null
        val json = encodeSnapshot(state.buildSnapshotEntries())
        if (json != lastSentJson) {
          lastSentJson = json
          onSnapshot(currentSessionGen, json)
        }
      }
    debounceRunnable = runnable
    handler.postDelayed(runnable, DEBOUNCE_MS)
  }

  private fun hasLocalNetworkPermission(): Boolean = hasLocalNetworkPermission(appContext)

  companion object {
    const val SERVICE_TYPE = "_noli-mesh._tcp."
    const val ACCESS_LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
    private const val ANDROID_17_API = 37
    const val MAX_CANDIDATES = 64
    const val MAX_ADDRS_PER_ENTRY = 4
    private const val RESOLVE_TIMEOUT_MS = 3_000L
    private const val MANUAL_REFRESH_TIMEOUT_MS = 1_500L
    private const val DEBOUNCE_MS = 150L
    private const val STOP_WAIT_SECONDS = 2L

    private val SERVICE_NAME_PATTERN = Regex("^noli-[0-9a-f]{16}$")
    private val TAG_PATTERN = Regex("^[0-9a-f]{16}$")

    /** Only true when running on Android 17+ AND compiled/targeting API 37+. */
    internal fun requiresRuntimePermission(context: Context): Boolean =
      Build.VERSION.SDK_INT >= ANDROID_17_API &&
        context.applicationInfo.targetSdkVersion >= ANDROID_17_API

    internal fun hasLocalNetworkPermission(context: Context): Boolean {
      if (!requiresRuntimePermission(context)) return true
      return ContextCompat.checkSelfPermission(context, ACCESS_LOCAL_NETWORK) ==
        PackageManager.PERMISSION_GRANTED
    }

    internal fun matchesServiceName(serviceName: String): Boolean =
      SERVICE_NAME_PATTERN.matches(serviceName)

    internal fun parseAttributes(attributes: Map<String, ByteArray?>): Pair<String, Boolean>? {
      val version = attributes["v"]?.toString(Charsets.UTF_8) ?: return null
      if (version != "1") return null
      val tag = attributes["t"]?.toString(Charsets.UTF_8)?.lowercase() ?: return null
      if (!TAG_PATTERN.matches(tag)) return null
      val pairing = attributes["p"]?.toString(Charsets.UTF_8) ?: return null
      val pairingOpen =
        when (pairing) {
          "0" -> false
          "1" -> true
          else -> return null
        }
      return tag to pairingOpen
    }

    internal fun rfc1918IPv4(address: InetAddress): String? {
      if (address !is Inet4Address) return null
      val bytes = address.address
      if (bytes.size != 4) return null
      val b0 = bytes[0].toInt() and 0xff
      val b1 = bytes[1].toInt() and 0xff
      val b2 = bytes[2].toInt() and 0xff
      val b3 = bytes[3].toInt() and 0xff
      val allowed =
        b0 == 10 ||
          (b0 == 172 && b1 in 16..31) ||
          (b0 == 192 && b1 == 168)
      return if (allowed) "$b0.$b1.$b2.$b3" else null
    }

    internal fun extractRfc1918IPv4s(addresses: List<InetAddress>): List<String> =
      addresses.mapNotNull(::rfc1918IPv4).distinct().sorted().take(MAX_ADDRS_PER_ENTRY)

    internal fun encodeSnapshot(entries: List<LanPeerSnapshot>): String {
      val sorted = entries.sortedBy { it.tag }.take(MAX_CANDIDATES)
      val out = StringBuilder(sorted.size * 64 + 2)
      out.append('[')
      for ((index, entry) in sorted.withIndex()) {
        if (index > 0) out.append(',')
        out.append("{\"addrs\":[")
        val addrs = entry.addrs.sorted().take(MAX_ADDRS_PER_ENTRY)
        for ((addrIndex, addr) in addrs.withIndex()) {
          if (addrIndex > 0) out.append(',')
          appendJsonString(out, addr)
        }
        out.append("],\"pairing_open\":")
        out.append(entry.pairingOpen)
        out.append(",\"tag\":")
        appendJsonString(out, entry.tag)
        out.append('}')
      }
      out.append(']')
      return out.toString()
    }

    private fun appendJsonString(out: StringBuilder, value: String) {
      out.append('"')
      for (ch in value) {
        when (ch) {
          '"' -> out.append("\\\"")
          '\\' -> out.append("\\\\")
          '\b' -> out.append("\\b")
          '\u000C' -> out.append("\\f")
          '\n' -> out.append("\\n")
          '\r' -> out.append("\\r")
          '\t' -> out.append("\\t")
          else -> {
            if (ch.code < 0x20) {
              out.append("\\u%04x".format(ch.code))
            } else {
              out.append(ch)
            }
          }
        }
      }
      out.append('"')
    }
  }
}
