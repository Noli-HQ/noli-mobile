import Darwin
import dnssd
import Network
import XCTest
@testable import NoliMeshRuntime

final class LanDiscoveryTests: XCTestCase {
    func testParseTxtRecordValidatesVersionTagAndPairingFlag() {
        let okClosed = LanDiscovery.parseTxtRecord(["v": "1", "t": "0123456789abcdef", "p": "0"])
        XCTAssertEqual(okClosed?.tag, "0123456789abcdef")
        XCTAssertEqual(okClosed?.pairingOpen, false)

        let okOpen = LanDiscovery.parseTxtRecord(["v": "1", "t": "ABCDEF0123456789", "p": "1"])
        XCTAssertEqual(okOpen?.tag, "abcdef0123456789")
        XCTAssertEqual(okOpen?.pairingOpen, true)

        XCTAssertNil(LanDiscovery.parseTxtRecord(["v": "2", "t": "0123456789abcdef", "p": "0"]))
        XCTAssertNil(LanDiscovery.parseTxtRecord(["v": "1", "t": "short", "p": "0"]))
        XCTAssertNil(LanDiscovery.parseTxtRecord(["v": "1", "t": "0123456789abcdeg", "p": "0"]))
        XCTAssertNil(LanDiscovery.parseTxtRecord(["v": "1", "t": "0123456789abcdef", "p": "2"]))
    }

    func testHostPortConvertsNetworkByteOrder() {
        let networkPort = UInt16(7443).bigEndian
        XCTAssertEqual(LanDiscovery.hostPort(fromNetworkOrder: networkPort), 7443)
    }

    func testRfc1918IPv4FilteringRejectsNonPrivateAddresses() {
        func makeAddr(_ text: String) -> in_addr {
            var addr = in_addr()
            _ = text.withCString { inet_pton(AF_INET, $0, &addr) }
            return addr
        }

        XCTAssertEqual(LanDiscovery.rfc1918IPv4String(makeAddr("10.0.0.5")), "10.0.0.5")
        XCTAssertEqual(LanDiscovery.rfc1918IPv4String(makeAddr("172.16.4.9")), "172.16.4.9")
        XCTAssertEqual(LanDiscovery.rfc1918IPv4String(makeAddr("172.31.255.1")), "172.31.255.1")
        XCTAssertEqual(LanDiscovery.rfc1918IPv4String(makeAddr("192.168.1.42")), "192.168.1.42")

        for blocked in ["127.0.0.1", "169.254.1.1", "100.64.0.1", "172.15.0.1", "172.32.0.1", "8.8.8.8", "0.0.0.0"] {
            XCTAssertNil(LanDiscovery.rfc1918IPv4String(makeAddr(blocked)), blocked)
        }
    }

    func testPolicyDeniedDetection() {
        let denied = NWError.dns(DNSServiceErrorType(kDNSServiceErr_PolicyDenied))
        let other = NWError.dns(DNSServiceErrorType(kDNSServiceErr_NoSuchRecord))
        XCTAssertTrue(LanDiscovery.isPolicyDenied(denied))
        XCTAssertFalse(LanDiscovery.isPolicyDenied(other))
    }

    func testEncodeSnapshotIsDeterministicAndBounded() {
        let entries = [
            LanPeerSnapshot(tag: "bbbbbbbbbbbbbbbb", pairingOpen: true, addrs: ["192.168.1.20:7443", "10.0.0.2:7443"]),
            LanPeerSnapshot(tag: "aaaaaaaaaaaaaaaa", pairingOpen: false, addrs: ["192.168.1.10:7443"])
        ]
        let json = LanDiscovery.encodeSnapshot(entries)
        XCTAssertEqual(
            json,
            "[{\"addrs\":[\"192.168.1.10:7443\"],\"pairing_open\":false,\"tag\":\"aaaaaaaaaaaaaaaa\"},{\"addrs\":[\"10.0.0.2:7443\",\"192.168.1.20:7443\"],\"pairing_open\":true,\"tag\":\"bbbbbbbbbbbbbbbb\"}]"
        )
    }

    func testStopClearsSnapshotImmediatelyWithSessionMetadata() {
        var snapshots: [(UInt64, UInt64, String)] = []
        let discovery = LanDiscovery(
            onSnapshot: { snapshots.append(($0, $1, $2)) },
            onPermission: { _, _ in }
        )
        discovery.testBeginSession(sessionGen: 7, pathEpoch: 3)
        discovery.stop(clearSnapshot: true)
        XCTAssertEqual(snapshots.count, 1)
        XCTAssertEqual(snapshots[0].0, 7)
        XCTAssertEqual(snapshots[0].1, 3)
        XCTAssertEqual(snapshots[0].2, "[]")
    }

    func testRapidLossAndReappearanceRejectsStaleResolveOperation() {
        let discovery = LanDiscovery(
            onSnapshot: { _, _, _ in },
            onPermission: { _, _ in }
        )
        discovery.testBeginSession(sessionGen: 1, pathEpoch: 1)
        let key = "noli-0123456789abcdef|local.|0"
        let oldOp = discovery.testAddCandidate(key: key, tag: "0123456789abcdef", pairingOpen: false)
        discovery.testRemoveCandidate(key: key)
        let newOp = discovery.testAddCandidate(key: key, tag: "0123456789abcdef", pairingOpen: true)

        // Late callback for the disappeared candidate's operation must be ignored.
        XCTAssertFalse(
            discovery.testDeliverResolve(
                key: key,
                opId: oldOp,
                sessionGen: 1,
                pathEpoch: 1,
                port: 7443,
                ip: "192.168.1.10"
            )
        )
        XCTAssertEqual(discovery.testSnapshotJson(), "[]")

        // Replacement operation succeeds and populates only the new candidate.
        XCTAssertTrue(
            discovery.testDeliverResolve(
                key: key,
                opId: newOp,
                sessionGen: 1,
                pathEpoch: 1,
                port: 7443,
                ip: "192.168.1.25"
            )
        )
        XCTAssertEqual(
            discovery.testSnapshotJson(),
            "[{\"addrs\":[\"192.168.1.25:7443\"],\"pairing_open\":true,\"tag\":\"0123456789abcdef\"}]"
        )
    }

    func testPathEpochAndSessionGenFenceRejectsCrossNetworkResolve() {
        let discovery = LanDiscovery(
            onSnapshot: { _, _, _ in },
            onPermission: { _, _ in }
        )
        discovery.testBeginSession(sessionGen: 1, pathEpoch: 1)
        let key = "noli-0123456789abcdef|local.|0"
        let op1 = discovery.testAddCandidate(key: key, tag: "0123456789abcdef", pairingOpen: false)

        // Roaming to a new Wi-Fi bumps sessionGen and pathEpoch.
        discovery.testBeginSession(sessionGen: 2, pathEpoch: 2)
        _ = discovery.testAddCandidate(key: key, tag: "0123456789abcdef", pairingOpen: false)

        XCTAssertFalse(
            discovery.testDeliverResolve(
                key: key,
                opId: op1,
                sessionGen: 1,
                pathEpoch: 1,
                port: 7443,
                ip: "10.0.0.9"
            )
        )
        XCTAssertEqual(discovery.testSnapshotJson(), "[]")
    }

    func testDeferredTeardownRetainsOperationAcrossBatchedCallbackAndReleasesAfterDrain() {
        let discovery = LanDiscovery(
            onSnapshot: { _, _, _ in },
            onPermission: { _, _ in }
        )
        discovery.testBeginSession(sessionGen: 1, pathEpoch: 1)
        XCTAssertTrue(discovery.testDeferredTeardownKeepsOperationAliveAcrossBatchedCallback())
    }
}
