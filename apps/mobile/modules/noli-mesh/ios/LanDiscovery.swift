import Darwin
import dnssd
import Foundation
import Network

/// One locally discovered `_noli-mesh._tcp` candidate ready for `noli_mesh_set_lan_peers`.
struct LanPeerSnapshot: Equatable {
    let tag: String
    let pairingOpen: Bool
    let addrs: [String]
}

/// Foreground, opt-in-only Bonjour discovery for `_noli-mesh._tcp.local.`.
///
/// Uses `NWBrowser` to browse TXT records (`v=1`, `t=<16-hex>`, `p=0|1`) and
/// `<dnssd/dns_sd.h>` (`DNSServiceResolve` + `DNSServiceGetAddrInfo`) for
/// zero-TCP IPv4 resolution. Never instantiates `NWConnection` and never runs
/// unless Mesh and LAN transport are both enabled in the foreground.
final class LanDiscovery: @unchecked Sendable {
    static let serviceType = "_noli-mesh._tcp"
    static let serviceDomain = "local."
    static let maxCandidates = 64
    static let maxAddrsPerEntry = 4
    static let resolveTimeoutSeconds: TimeInterval = 3.0
    static let debounceSeconds: TimeInterval = 0.15

    private let queue = DispatchQueue(label: "codes.noli.mobile.mesh.lan", qos: .utility)
    private let onSnapshot: (UInt64, UInt64, String) -> Void
    private let onPermission: (String, Bool) -> Void
    private let onDiscoveryStopped: (UInt64) -> Void

    private var browser: NWBrowser?
    private var generation: UInt64 = 0
    private var activeSessionGen: UInt64 = 0
    private var activePathEpoch: UInt64 = 0
    private var nextOpId: UInt64 = 0
    private var candidates: [String: Candidate] = [:]
    private var activeResolves: [UInt64: ResolveOperation] = [:]
    private var debounceWork: DispatchWorkItem?
    private var lastSentJson: String?

    private struct Candidate {
        let key: String
        let serviceName: String
        let serviceType: String
        let domain: String
        let interfaceIndex: UInt32
        var tag: String
        var pairingOpen: Bool
        var port: UInt16?
        var ips: [String]
        var activeOpId: UInt64?
    }

    private final class ResolveOperation {
        weak var owner: LanDiscovery?
        let opId: UInt64
        let generation: UInt64
        let sessionGen: UInt64
        let pathEpoch: UInt64
        let candidateKey: String
        var resolveRef: DNSServiceRef?
        var addrRef: DNSServiceRef?
        var timeoutWork: DispatchWorkItem?
        var finished = false
        var resolveCompleted = false
        /// Set on a TXT-triggered re-resolve so the first new IP replaces prior IPs without evicting early.
        var replaceExistingIps = false

        init(
            owner: LanDiscovery,
            opId: UInt64,
            generation: UInt64,
            sessionGen: UInt64,
            pathEpoch: UInt64,
            candidateKey: String
        ) {
            self.owner = owner
            self.opId = opId
            self.generation = generation
            self.sessionGen = sessionGen
            self.pathEpoch = pathEpoch
            self.candidateKey = candidateKey
        }
    }

    init(
        onSnapshot: @escaping (UInt64, UInt64, String) -> Void,
        onPermission: @escaping (String, Bool) -> Void,
        onDiscoveryStopped: @escaping (UInt64) -> Void = { _ in }
    ) {
        self.onSnapshot = onSnapshot
        self.onPermission = onPermission
        self.onDiscoveryStopped = onDiscoveryStopped
    }

    /// Starts browsing on `sessionGen` and `pathEpoch`. Any prior browse generation is cancelled first.
    func start(sessionGen: UInt64, pathEpoch: UInt64) {
        queue.async { [weak self] in
            self?.startOnQueue(sessionGen: sessionGen, pathEpoch: pathEpoch)
        }
    }

    /// Synchronously stops browsing, cancels all pending DNS-SD resolves, and
    /// optionally delivers `"[]"` so Mesh Core drops stale LAN candidates.
    func stop(clearSnapshot: Bool) {
        queue.sync {
            self.stopOnQueue(clearSnapshot: clearSnapshot)
        }
    }

    /// Synchronously flushes any debounced snapshot and returns `(sessionGen, pathEpoch, json)`
    /// while browsing is active, so manual `discoverLan` pushes the freshest candidates first.
    func flushPendingSnapshot() -> (UInt64, UInt64, String)? {
        queue.sync {
            guard browser != nil else { return nil }
            debounceWork?.cancel()
            debounceWork = nil
            let json = LanDiscovery.encodeSnapshot(buildSnapshotEntries())
            lastSentJson = json
            return (activeSessionGen, activePathEpoch, json)
        }
    }

    // MARK: - Queue-confined lifecycle

    private func startOnQueue(sessionGen: UInt64, pathEpoch: UInt64) {
        stopOnQueue(clearSnapshot: false)
        generation &+= 1
        activeSessionGen = sessionGen
        activePathEpoch = pathEpoch
        lastSentJson = nil
        let currentGen = generation

        let descriptor = NWBrowser.Descriptor.bonjourWithTXTRecord(
            type: LanDiscovery.serviceType,
            domain: LanDiscovery.serviceDomain
        )
        let params = NWParameters.tcp
        params.includePeerToPeer = false
        let newBrowser = NWBrowser(for: descriptor, using: params)

        newBrowser.stateUpdateHandler = { [weak self] state in
            guard let self, self.generation == currentGen else { return }
            switch state {
            case .ready:
                self.onPermission("granted", false)
            case .waiting(let error):
                if LanDiscovery.isPolicyDenied(error) {
                    self.onPermission("denied", false)
                }
            case .failed(let error):
                if LanDiscovery.isPolicyDenied(error) {
                    self.onPermission("denied", false)
                }
                self.stopOnQueue(clearSnapshot: true)
                self.onDiscoveryStopped(sessionGen)
            default:
                break
            }
        }

        newBrowser.browseResultsChangedHandler = { [weak self] results, _ in
            guard let self, self.generation == currentGen else { return }
            self.handleBrowseResults(
                results,
                generation: currentGen,
                sessionGen: sessionGen,
                pathEpoch: pathEpoch
            )
        }

        browser = newBrowser
        newBrowser.start(queue: queue)
    }

    private func stopOnQueue(clearSnapshot: Bool) {
        let prevSessionGen = activeSessionGen
        let prevPathEpoch = activePathEpoch
        generation &+= 1
        debounceWork?.cancel()
        debounceWork = nil
        browser?.stateUpdateHandler = nil
        browser?.browseResultsChangedHandler = nil
        browser?.cancel()
        browser = nil

        for (_, op) in activeResolves {
            tearDownOperation(op, deferDeallocate: false)
        }
        activeResolves.removeAll()
        candidates.removeAll()

        if clearSnapshot {
            lastSentJson = "[]"
            onSnapshot(prevSessionGen, prevPathEpoch, "[]")
        }
    }

    private func tearDownOperation(_ op: ResolveOperation, deferDeallocate: Bool) {
        op.finished = true
        op.timeoutWork?.cancel()
        op.timeoutWork = nil
        let addrRef = op.addrRef
        op.addrRef = nil
        let resolveRef = op.resolveRef
        op.resolveRef = nil
        let release = {
            // Keep `op` strongly alive until every DNSServiceRef carrying an unretained
            // context pointer to `op` has been deallocated on `queue`.
            withExtendedLifetime(op) {
                if let ref = addrRef { DNSServiceRefDeallocate(ref) }
                if let ref = resolveRef { DNSServiceRefDeallocate(ref) }
            }
        }
        if deferDeallocate {
            queue.async(execute: release)
        } else {
            release()
        }
    }

    private func finishOperation(_ op: ResolveOperation, deferDeallocate: Bool) {
        tearDownOperation(op, deferDeallocate: deferDeallocate)
        activeResolves.removeValue(forKey: op.opId)
        if var candidate = candidates[op.candidateKey], candidate.activeOpId == op.opId {
            candidate.activeOpId = nil
            candidates[op.candidateKey] = candidate
        }
    }

    private func cancelActiveResolve(for key: String) {
        guard let opId = candidates[key]?.activeOpId, let op = activeResolves[opId] else { return }
        finishOperation(op, deferDeallocate: false)
    }

    // MARK: - Browse & zero-TCP DNS-SD resolution

    private func handleBrowseResults(
        _ results: Set<NWBrowser.Result>,
        generation: UInt64,
        sessionGen: UInt64,
        pathEpoch: UInt64
    ) {
        var seenKeys = Set<String>()

        for result in results {
            guard case let .service(name, type, domain, interface) = result.endpoint else { continue }
            guard case let .bonjour(txt) = result.metadata else { continue }
            guard let parsed = LanDiscovery.parseTxtRecord(txt.dictionary) else { continue }

            let ifaceIndex = UInt32(max(0, interface?.index ?? 0))
            let key = "\(name)|\(domain)|\(ifaceIndex)"
            seenKeys.insert(key)

            if var existing = candidates[key] {
                let txtChanged = existing.tag != parsed.tag || existing.pairingOpen != parsed.pairingOpen
                let needsResolve = existing.activeOpId == nil && (existing.port == nil || existing.ips.isEmpty)
                existing.tag = parsed.tag
                existing.pairingOpen = parsed.pairingOpen
                candidates[key] = existing
                if txtChanged {
                    // Preserve existing port/IPs while re-resolving so a flush or manual
                    // discoverLan in this window does not transiently evict the peer.
                    cancelActiveResolve(for: key)
                    if let refreshed = candidates[key] {
                        startResolve(
                            candidate: refreshed,
                            generation: generation,
                            sessionGen: sessionGen,
                            pathEpoch: pathEpoch,
                            replaceExistingIps: true
                        )
                    }
                    scheduleFlush(generation: generation, sessionGen: sessionGen, pathEpoch: pathEpoch)
                } else if needsResolve {
                    startResolve(
                        candidate: existing,
                        generation: generation,
                        sessionGen: sessionGen,
                        pathEpoch: pathEpoch,
                        replaceExistingIps: false
                    )
                }
                continue
            }

            guard candidates.count < LanDiscovery.maxCandidates else { continue }
            let candidate = Candidate(
                key: key,
                serviceName: name,
                serviceType: type,
                domain: domain,
                interfaceIndex: ifaceIndex,
                tag: parsed.tag,
                pairingOpen: parsed.pairingOpen,
                port: nil,
                ips: [],
                activeOpId: nil
            )
            candidates[key] = candidate
            startResolve(
                candidate: candidate,
                generation: generation,
                sessionGen: sessionGen,
                pathEpoch: pathEpoch,
                replaceExistingIps: false
            )
        }

        var removedAny = false
        for existingKey in Array(candidates.keys) where !seenKeys.contains(existingKey) {
            cancelActiveResolve(for: existingKey)
            candidates.removeValue(forKey: existingKey)
            removedAny = true
        }
        if removedAny {
            scheduleFlush(generation: generation, sessionGen: sessionGen, pathEpoch: pathEpoch)
        }
    }

    private func startResolve(
        candidate: Candidate,
        generation: UInt64,
        sessionGen: UInt64,
        pathEpoch: UInt64,
        replaceExistingIps: Bool
    ) {
        nextOpId &+= 1
        let opId = nextOpId
        let op = ResolveOperation(
            owner: self,
            opId: opId,
            generation: generation,
            sessionGen: sessionGen,
            pathEpoch: pathEpoch,
            candidateKey: candidate.key
        )
        op.replaceExistingIps = replaceExistingIps
        activeResolves[opId] = op
        if var stored = candidates[candidate.key] {
            stored.activeOpId = opId
            candidates[candidate.key] = stored
        }

        let deadline = DispatchWorkItem { [weak self, weak op] in
            guard let self, let op else { return }
            self.finishOperation(op, deferDeallocate: false)
        }
        op.timeoutWork = deadline
        queue.asyncAfter(deadline: .now() + LanDiscovery.resolveTimeoutSeconds, execute: deadline)

        var ref: DNSServiceRef?
        let err = DNSServiceResolve(
            &ref,
            0,
            candidate.interfaceIndex,
            candidate.serviceName,
            candidate.serviceType,
            candidate.domain,
            LanDiscovery.resolveCallback,
            Unmanaged.passUnretained(op).toOpaque()
        )
        guard err == kDNSServiceErr_NoError, let resolveRef = ref else {
            finishOperation(op, deferDeallocate: false)
            return
        }
        op.resolveRef = resolveRef
        guard DNSServiceSetDispatchQueue(resolveRef, queue) == kDNSServiceErr_NoError else {
            finishOperation(op, deferDeallocate: false)
            return
        }
    }

    private static let resolveCallback: DNSServiceResolveReply = {
        _, _, interfaceIndex, errorCode, _, hostTarget, portNetworkOrder, _, _, context in
        guard let context else { return }
        let op = Unmanaged<ResolveOperation>.fromOpaque(context).takeUnretainedValue()
        // Ignore batched second replies or replies arriving after teardown queued deferred dealloc.
        guard !op.finished, !op.resolveCompleted, op.resolveRef != nil, op.addrRef == nil else {
            return
        }
        guard let owner = op.owner else { return }
        guard errorCode == kDNSServiceErr_NoError,
              owner.generation == op.generation,
              owner.activeSessionGen == op.sessionGen,
              owner.activePathEpoch == op.pathEpoch,
              let hostTarget,
              var candidate = owner.candidates[op.candidateKey],
              candidate.activeOpId == op.opId
        else {
            owner.finishOperation(op, deferDeallocate: true)
            return
        }

        let host = String(cString: hostTarget)
        let port = LanDiscovery.hostPort(fromNetworkOrder: portNetworkOrder)
        guard port > 0 else {
            owner.finishOperation(op, deferDeallocate: true)
            return
        }
        op.resolveCompleted = true
        candidate.port = port
        owner.candidates[op.candidateKey] = candidate

        // Defer deallocating the resolve ref onto owner.queue (keeping `op` strongly alive)
        // so we never deallocate re-entrantly inside DNSServiceProcessResult or free `op` early.
        if let ref = op.resolveRef {
            op.resolveRef = nil
            owner.queue.async {
                withExtendedLifetime(op) { DNSServiceRefDeallocate(ref) }
            }
        }

        var addrRef: DNSServiceRef?
        let err = DNSServiceGetAddrInfo(
            &addrRef,
            0,
            interfaceIndex,
            DNSServiceProtocol(kDNSServiceProtocol_IPv4),
            host,
            LanDiscovery.addrInfoCallback,
            Unmanaged.passUnretained(op).toOpaque()
        )
        guard err == kDNSServiceErr_NoError, let validAddrRef = addrRef else {
            owner.finishOperation(op, deferDeallocate: true)
            return
        }
        op.addrRef = validAddrRef
        guard DNSServiceSetDispatchQueue(validAddrRef, owner.queue) == kDNSServiceErr_NoError else {
            owner.finishOperation(op, deferDeallocate: true)
            return
        }
    }

    private static let addrInfoCallback: DNSServiceGetAddrInfoReply = {
        _, flags, _, errorCode, _, address, _, context in
        guard let context else { return }
        let op = Unmanaged<ResolveOperation>.fromOpaque(context).takeUnretainedValue()
        guard !op.finished else { return }
        guard let owner = op.owner else { return }
        guard owner.generation == op.generation,
              owner.activeSessionGen == op.sessionGen,
              owner.activePathEpoch == op.pathEpoch,
              var candidate = owner.candidates[op.candidateKey],
              candidate.activeOpId == op.opId
        else {
            owner.finishOperation(op, deferDeallocate: true)
            return
        }

        if errorCode == kDNSServiceErr_NoError,
           let address,
           address.pointee.sa_family == sa_family_t(AF_INET) {
            let ipv4 = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr }
            if let ip = LanDiscovery.rfc1918IPv4String(ipv4) {
                if op.replaceExistingIps {
                    op.replaceExistingIps = false
                    candidate.ips = [ip]
                    owner.candidates[op.candidateKey] = candidate
                    owner.scheduleFlush(
                        generation: op.generation,
                        sessionGen: op.sessionGen,
                        pathEpoch: op.pathEpoch
                    )
                } else if !candidate.ips.contains(ip) && candidate.ips.count < LanDiscovery.maxAddrsPerEntry {
                    candidate.ips.append(ip)
                    owner.candidates[op.candidateKey] = candidate
                    owner.scheduleFlush(
                        generation: op.generation,
                        sessionGen: op.sessionGen,
                        pathEpoch: op.pathEpoch
                    )
                }
            }
        }

        let moreComing = (flags & DNSServiceFlags(kDNSServiceFlagsMoreComing)) != 0
        if errorCode != kDNSServiceErr_NoError || !moreComing {
            owner.finishOperation(op, deferDeallocate: true)
        }
    }

    private func scheduleFlush(generation: UInt64, sessionGen: UInt64, pathEpoch: UInt64) {
        debounceWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self,
                  self.generation == generation,
                  self.activeSessionGen == sessionGen,
                  self.activePathEpoch == pathEpoch
            else { return }
            self.debounceWork = nil
            let entries = self.buildSnapshotEntries()
            let json = LanDiscovery.encodeSnapshot(entries)
            if json != self.lastSentJson {
                self.lastSentJson = json
                self.onSnapshot(sessionGen, pathEpoch, json)
            }
        }
        debounceWork = work
        queue.asyncAfter(deadline: .now() + LanDiscovery.debounceSeconds, execute: work)
    }

    private func buildSnapshotEntries() -> [LanPeerSnapshot] {
        var byTag: [String: (pairingOpen: Bool, addrs: Set<String>)] = [:]
        for candidate in candidates.values {
            guard let port = candidate.port, port > 0, !candidate.ips.isEmpty else { continue }
            var current = byTag[candidate.tag] ?? (pairingOpen: false, addrs: Set<String>())
            current.pairingOpen = current.pairingOpen || candidate.pairingOpen
            for ip in candidate.ips {
                current.addrs.insert("\(ip):\(port)")
            }
            byTag[candidate.tag] = current
        }

        return byTag.keys.sorted().prefix(LanDiscovery.maxCandidates).compactMap { tag in
            guard let value = byTag[tag] else { return nil }
            let addrs = value.addrs.sorted().prefix(LanDiscovery.maxAddrsPerEntry).map { $0 }
            guard !addrs.isEmpty else { return nil }
            return LanPeerSnapshot(tag: tag, pairingOpen: value.pairingOpen, addrs: addrs)
        }
    }

    // MARK: - Test-only deterministic lifecycle hooks

    /// Starts a test session without opening a live `NWBrowser`, returning its generation.
    @discardableResult
    func testBeginSession(sessionGen: UInt64, pathEpoch: UInt64) -> UInt64 {
        queue.sync {
            stopOnQueue(clearSnapshot: false)
            generation &+= 1
            activeSessionGen = sessionGen
            activePathEpoch = pathEpoch
            lastSentJson = nil
            return generation
        }
    }

    /// Simulates a discovered service entering resolution; returns the minted `opId`.
    func testAddCandidate(key: String, tag: String, pairingOpen: Bool) -> UInt64 {
        queue.sync {
            nextOpId &+= 1
            let opId = nextOpId
            candidates[key] = Candidate(
                key: key,
                serviceName: key,
                serviceType: LanDiscovery.serviceType,
                domain: LanDiscovery.serviceDomain,
                interfaceIndex: 0,
                tag: tag,
                pairingOpen: pairingOpen,
                port: nil,
                ips: [],
                activeOpId: opId
            )
            return opId
        }
    }

    /// Simulates a candidate disappearing from browse results (cancelling its active op).
    func testRemoveCandidate(key: String) {
        queue.sync {
            cancelActiveResolve(for: key)
            candidates.removeValue(forKey: key)
        }
    }

    /// Simulates a resolve/addr callback arriving for `(key, opId, sessionGen, pathEpoch)`.
    /// Returns true iff the callback was accepted (not stale or replaced).
    @discardableResult
    func testDeliverResolve(
        key: String,
        opId: UInt64,
        sessionGen: UInt64,
        pathEpoch: UInt64,
        port: UInt16,
        ip: String
    ) -> Bool {
        queue.sync {
            guard activeSessionGen == sessionGen,
                  activePathEpoch == pathEpoch,
                  var candidate = candidates[key],
                  candidate.activeOpId == opId
            else { return false }
            candidate.port = port
            if !candidate.ips.contains(ip) { candidate.ips.append(ip) }
            candidate.activeOpId = nil
            candidates[key] = candidate
            return true
        }
    }

    func testSnapshotJson() -> String {
        queue.sync {
            LanDiscovery.encodeSnapshot(buildSnapshotEntries())
        }
    }

    /// Exercises real `finishOperation(deferDeallocate: true)` lifetime + `addrInfoCallback` guard:
    /// returns true iff `op` stayed alive until the deferred queue block ran and a batched callback
    /// arriving after `finishOperation` was safely ignored without crashing or mutating state.
    func testDeferredTeardownKeepsOperationAliveAcrossBatchedCallback() -> Bool {
        weak var weakOp: ResolveOperation?
        var aliveBeforeDeferredDrain = false
        var acceptedAfterFinish = true

        queue.sync {
            do {
                let op = ResolveOperation(
                    owner: self,
                    opId: 999,
                    generation: generation,
                    sessionGen: activeSessionGen,
                    pathEpoch: activePathEpoch,
                    candidateKey: "noli-0123456789abcdef|local.|0"
                )
                weakOp = op
                activeResolves[op.opId] = op
                finishOperation(op, deferDeallocate: true)
            }
            // Local strong `op` is now out of scope and removed from `activeResolves`;
            // only the deferred queue block keeps `op` alive until `queue` drains.
            aliveBeforeDeferredDrain = (weakOp != nil)
            if let liveOp = weakOp {
                let ptr = Unmanaged.passUnretained(liveOp).toOpaque()
                LanDiscovery.addrInfoCallback(
                    nil,
                    0,
                    0,
                    DNSServiceErrorType(kDNSServiceErr_NoError),
                    nil,
                    nil,
                    0,
                    ptr
                )
                acceptedAfterFinish = !liveOp.finished || !candidates.isEmpty || !activeResolves.isEmpty
            }
        }
        // Drain the deferred deallocation block on `queue`.
        queue.sync {}
        return aliveBeforeDeferredDrain && !acceptedAfterFinish && weakOp == nil
    }

    // MARK: - Pure helpers (tested directly in LanDiscoveryTests)

    static func isPolicyDenied(_ error: NWError) -> Bool {
        if case let .dns(code) = error, code == DNSServiceErrorType(kDNSServiceErr_PolicyDenied) {
            return true
        }
        return false
    }

    /// Converts a DNS-SD network-byte-order port into a host-order port number.
    static func hostPort(fromNetworkOrder rawPort: UInt16) -> UInt16 {
        UInt16(bigEndian: rawPort)
    }

    /// Validates TXT keys (`v=1`, `t=<16-hex>`, `p=0|1`) from `_noli-mesh._tcp`.
    static func parseTxtRecord(_ dict: [String: String]) -> (tag: String, pairingOpen: Bool)? {
        guard dict["v"] == "1" else { return nil }
        guard let rawTag = dict["t"] else { return nil }
        let tag = rawTag.lowercased()
        guard tag.count == 16, tag.unicodeScalars.allSatisfy({
            ($0 >= "0" && $0 <= "9") || ($0 >= "a" && $0 <= "f")
        }) else {
            return nil
        }
        guard let pairingRaw = dict["p"], pairingRaw == "0" || pairingRaw == "1" else {
            return nil
        }
        return (tag: tag, pairingOpen: pairingRaw == "1")
    }

    /// Returns dotted-decimal string iff `addr` is RFC 1918 IPv4 (`10/8`, `172.16/12`, `192.168/16`).
    static func rfc1918IPv4String(_ addr: in_addr) -> String? {
        let host = UInt32(bigEndian: addr.s_addr)
        let b0 = UInt8((host >> 24) & 0xff)
        let b1 = UInt8((host >> 16) & 0xff)
        let b2 = UInt8((host >> 8) & 0xff)
        let b3 = UInt8(host & 0xff)
        let allowed =
            b0 == 10 ||
            (b0 == 172 && (b1 >= 16 && b1 <= 31)) ||
            (b0 == 192 && b1 == 168)
        guard allowed else { return nil }
        return "\(b0).\(b1).\(b2).\(b3)"
    }

    /// Encodes validated snapshots into the deterministic JSON array expected by `noli_mesh_set_lan_peers`.
    static func encodeSnapshot(_ entries: [LanPeerSnapshot]) -> String {
        let capped = entries.sorted { $0.tag < $1.tag }.prefix(maxCandidates)
        let payload: [[String: Any]] = capped.map { entry in
            [
                "tag": entry.tag,
                "pairing_open": entry.pairingOpen,
                "addrs": Array(entry.addrs.sorted().prefix(maxAddrsPerEntry))
            ]
        }
        guard let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]),
              let json = String(data: data, encoding: .utf8)
        else {
            return "[]"
        }
        return json
    }
}
