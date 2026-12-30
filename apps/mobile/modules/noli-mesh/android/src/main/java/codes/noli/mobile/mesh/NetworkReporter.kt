package codes.noli.mobile.mesh

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Handler
import android.os.HandlerThread
import org.json.JSONArray
import org.json.JSONObject
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.SocketException

internal enum class LocalTransportKind {
  ETHERNET,
  WIFI,
}

/**
 * Describes the device network for `noli_mesh_set_network` and tracks active
 * non-VPN local networks (Ethernet preferred over Wi-Fi) using two separate
 * [NetworkRequest] registrations so Wi-Fi/Ethernet never require both
 * transports simultaneously and roaming handoffs never clobber the new network.
 */
internal class NetworkReporter(
  context: Context,
  private val report: (String) -> Unit,
  private val onLocalNetworkChanged: (Network?) -> Unit = {}
) {
  private val connectivity = context.getSystemService(ConnectivityManager::class.java)
  private val lock = Any()
  private var callbackThread: HandlerThread? = null
  private var defaultLink: LinkProperties? = null
  private val localNetworks = LinkedHashMap<Network, LocalTransportKind>()
  private var activeLocalNetwork: Network? = null

  private val defaultCallback =
    object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        changed(connectivity.getLinkProperties(network))
      }

      override fun onLinkPropertiesChanged(
        network: Network,
        linkProperties: LinkProperties
      ) {
        changed(linkProperties)
      }

      override fun onLost(network: Network) {
        changed(null)
      }
    }

  private val wifiCallback = localCallback(LocalTransportKind.WIFI)
  private val ethernetCallback = localCallback(LocalTransportKind.ETHERNET)

  private fun localCallback(kind: LocalTransportKind) =
    object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        updateLocalNetwork { localNetworks[network] = kind }
      }

      override fun onLost(network: Network) {
        updateLocalNetwork { localNetworks.remove(network) }
      }
    }

  /** The current network as Mesh Core JSON, read synchronously. */
  fun currentReport(): String {
    val link =
      synchronized(lock) {
        defaultLink
          ?: connectivity.activeNetwork?.let { connectivity.getLinkProperties(it) }
      }
    return describe(link)
  }

  /** The active non-VPN local network (Ethernet preferred over Wi-Fi), if any. */
  fun currentLocalNetwork(): Network? = synchronized(lock) { activeLocalNetwork }

  /** "available" while the device has a default network, otherwise "unavailable". */
  fun availability(): String {
    val link =
      synchronized(lock) {
        defaultLink
          ?: connectivity.activeNetwork?.let { connectivity.getLinkProperties(it) }
      }
    return if (link != null) "available" else "unavailable"
  }

  /** Reports on every default-network and local-network change until [stop]. */
  fun start() {
    val thread = HandlerThread("noli-mesh-network").apply { start() }
    val handler = Handler(thread.looper)
    synchronized(lock) { callbackThread = thread }
    connectivity.registerDefaultNetworkCallback(defaultCallback, handler)
    val wifiRequest =
      NetworkRequest.Builder()
        .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
        .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
        .build()
    val ethernetRequest =
      NetworkRequest.Builder()
        .addTransportType(NetworkCapabilities.TRANSPORT_ETHERNET)
        .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
        .build()
    connectivity.registerNetworkCallback(wifiRequest, wifiCallback, handler)
    connectivity.registerNetworkCallback(ethernetRequest, ethernetCallback, handler)
  }

  fun stop() {
    val thread =
      synchronized(lock) {
        localNetworks.clear()
        activeLocalNetwork = null
        callbackThread.also { callbackThread = null }
      } ?: return
    unregisterQuietly(defaultCallback)
    unregisterQuietly(wifiCallback)
    unregisterQuietly(ethernetCallback)
    thread.quitSafely()
  }

  private fun unregisterQuietly(callback: ConnectivityManager.NetworkCallback) {
    try {
      connectivity.unregisterNetworkCallback(callback)
    } catch (ignored: IllegalArgumentException) {
      // Already unregistered.
    }
  }

  private fun updateLocalNetwork(mutate: () -> Unit) {
    val next =
      synchronized(lock) {
        mutate()
        val chosen = selectPreferredLocalNetwork(localNetworks)
        if (chosen == activeLocalNetwork) return
        activeLocalNetwork = chosen
        chosen
      }
    onLocalNetworkChanged(next)
  }

  private fun changed(link: LinkProperties?) {
    synchronized(lock) { defaultLink = link }
    report(describe(link))
  }

  companion object {
    internal fun <T> selectPreferredLocalNetwork(networks: Map<T, LocalTransportKind>): T? {
      var wifi: T? = null
      for ((network, kind) in networks) {
        if (kind == LocalTransportKind.ETHERNET) return network
        if (wifi == null && kind == LocalTransportKind.WIFI) wifi = network
      }
      return wifi
    }

    fun describe(link: LinkProperties?): String {
      val interfaces = JSONArray()
      val names = HashSet<String>()
      for (iface in enumerate()) {
        names += iface.name
        interfaces.put(describe(iface))
      }
      val defaultName = link?.interfaceName?.takeIf { it in names } ?: ""
      return JSONObject()
        .put("interfaces", interfaces)
        .put("default_interface", defaultName)
        .put("gateway", if (defaultName.isEmpty()) "" else gateway(link))
        .toString()
    }

    private fun enumerate(): List<NetworkInterface> =
      try {
        NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
      } catch (ignored: SocketException) {
        emptyList()
      }

    private fun describe(iface: NetworkInterface): JSONObject {
      val addresses = iface.interfaceAddresses.filter { it.address != null }
      // Only IPv4 addresses of broadcast-capable interfaces carry a broadcast address.
      val broadcast = addresses.any { it.broadcast != null }
      val addrs = JSONArray()
      for (address in addresses) {
        // hostAddress of an IPv6 address may end in a %zone, which the report must not carry.
        address.address.hostAddress?.let { host ->
          addrs.put("${host.substringBefore('%')}/${address.networkPrefixLength}")
        }
      }
      return JSONObject()
        .put("name", iface.name)
        .put("index", iface.index)
        .put("mtu", flag { iface.mtu } ?: 0)
        .put("up", flag { iface.isUp } ?: false)
        .put("broadcast", broadcast)
        .put("loopback", flag { iface.isLoopback } ?: false)
        .put("point_to_point", flag { iface.isPointToPoint } ?: false)
        .put("multicast", flag { iface.supportsMulticast() } ?: false)
        .put("addrs", addrs)
    }

    /** An interface that vanished mid-enumeration answers with SocketException. */
    private inline fun <T> flag(read: () -> T): T? =
      try {
        read()
      } catch (ignored: SocketException) {
        null
      }

    /** The IPv4 default route's gateway, or "" (for example on cellular). */
    private fun gateway(link: LinkProperties?): String =
      link
        ?.routes
        ?.firstOrNull { route ->
          val gw = route.gateway
          route.isDefaultRoute && gw is Inet4Address && !gw.isAnyLocalAddress
        }?.gateway
        ?.hostAddress ?: ""
  }
}
