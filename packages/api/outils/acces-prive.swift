// ACC02: local host. The proof modes never instantiate RealVault or an AppKit window.
import Foundation
import AppKit
import CoreImage
import Vision
import Security
import CryptoKit
import LocalAuthentication
import Darwin

private enum Refusal: String, Error {
    case refused, exists, unavailable, `protocol`, timeout, cancelled
}
private let frameLimit = 16_384
private let appPrefix = "https://aimmo-api.shawez.workers.dev/app/#invitation="

private func matches(_ text: String, _ pattern: String) -> Bool {
    text.range(of: pattern, options: .regularExpression) == text.startIndex..<text.endIndex
}
private func fields(_ value: [String: Any], _ expected: [String]) throws {
    guard Set(value.keys) == Set(expected) else { throw Refusal.protocol }
}
private func versionOne(_ value: Any?) -> Bool {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return false }
    return number.doubleValue == 1
}
private func literalTrue(_ value: Any?) -> Bool {
    guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return false }
    return number.boolValue
}
private func sessionOf(_ value: [String: Any]) -> String? {
    guard let session = value["session"] as? String, matches(session, "^[0-9a-f]{32}$") else { return nil }
    return session
}
private func dateOf(_ value: String) throws -> Date {
    guard matches(value, "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z$") else { throw Refusal.protocol }
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let date = formatter.date(from: value), formatter.string(from: date) == value else { throw Refusal.protocol }
    return date
}
private func canonicalData(_ value: Any?, max: Int) throws -> Data {
    guard let text = value as? String, !text.isEmpty, text.utf8.count <= ((max + 2) / 3) * 4,
          text.utf8.count % 4 == 0, matches(text, "^[A-Za-z0-9+/]+={0,2}$"),
          let data = Data(base64Encoded: text), !data.isEmpty, data.count <= max,
          data.base64EncodedString() == text else { throw Refusal.protocol }
    return data
}
private func fingerprintOf(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

// One reader and main-thread-serialized writes use the two directions of this fd.
private final class FrameIO: @unchecked Sendable {
    private let fd: Int32
    init(_ fd: Int32 = 3) throws {
        var info = stat()
        guard fd > 2, fstat(fd, &info) == 0 else { throw Refusal.protocol }
        let kind = info.st_mode & S_IFMT
        guard kind == S_IFSOCK || (kind == S_IFIFO && info.st_nlink == 0) else { throw Refusal.protocol }
        if kind == S_IFSOCK {
            for peer in [false, true] {
                var address = sockaddr_un(), length = socklen_t(MemoryLayout<sockaddr_un>.size)
                let result = withUnsafeMutablePointer(to: &address) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                        peer ? getpeername(fd, $0, &length) : getsockname(fd, $0, &length)
                    }
                }
                let unnamed = withUnsafeBytes(of: address.sun_path) { $0.allSatisfy { $0 == 0 } }
                guard result == 0, address.sun_family == sa_family_t(AF_UNIX), unnamed else { throw Refusal.protocol }
            }
        }
        self.fd = fd
    }
    private func ready(_ events: Int16, deadline: TimeInterval) throws {
        while true {
            let remaining = deadline - ProcessInfo.processInfo.systemUptime
            guard remaining > 0 else { throw Refusal.timeout }
            var item = pollfd(fd: fd, events: events, revents: 0)
            let result = poll(&item, 1, Int32(min(remaining * 1000, 1000)))
            if result < 0 { if errno == EINTR { continue }; throw Refusal.cancelled }
            if result == 0 { continue }
            if item.revents & events != 0 { return }
            if item.revents & Int16(POLLERR | POLLHUP | POLLNVAL) != 0 { throw Refusal.cancelled }
        }
    }
    private func readBytes(_ count: Int, deadline: TimeInterval) throws -> Data {
        var data = Data(count: count), offset = 0
        while offset < count {
            try ready(Int16(POLLIN), deadline: deadline)
            let result = data.withUnsafeMutableBytes { raw in Darwin.read(fd, raw.baseAddress!.advanced(by: offset), count - offset) }
            if result < 0 { if errno == EINTR { continue }; throw Refusal.cancelled }
            guard result > 0 else { throw Refusal.cancelled }
            offset += result
        }
        return data
    }
    func receive(timeout: TimeInterval = 5) throws -> [String: Any] {
        let deadline = ProcessInfo.processInfo.systemUptime + timeout
        let header = try readBytes(4, deadline: deadline)
        let count = header.reduce(0) { ($0 << 8) | Int($1) }
        guard count > 0, count <= frameLimit else { throw Refusal.protocol }
        let data = try readBytes(count, deadline: deadline)
        guard String(data: data, encoding: .utf8) != nil,
              let value = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw Refusal.protocol }
        return value
    }
    func send(_ value: [String: Any]) throws {
        let body = try JSONSerialization.data(withJSONObject: value)
        guard body.count > 0, body.count <= frameLimit else { throw Refusal.protocol }
        var count = UInt32(body.count).bigEndian
        var bytes = withUnsafeBytes(of: &count) { Data($0) }; bytes.append(body)
        let deadline = ProcessInfo.processInfo.systemUptime + 5
        var offset = 0
        while offset < bytes.count {
            try ready(Int16(POLLOUT), deadline: deadline)
            let written = bytes.withUnsafeBytes { raw in Darwin.write(fd, raw.baseAddress!.advanced(by: offset), bytes.count - offset) }
            if written < 0 { if errno == EINTR { continue }; throw Refusal.cancelled }
            guard written > 0 else { throw Refusal.cancelled }; offset += written
        }
    }
}

private struct OpenMessage {
    let operation: String
    let session: String
    let fingerprint: String?
    let expires: Date?
    init(_ value: [String: Any]) throws {
        guard versionOne(value["version"]), value["type"] as? String == "open", let session = sessionOf(value),
              let operation = value["operation"] as? String, ["receive", "initialize"].contains(operation) else { throw Refusal.protocol }
        guard literalTrue(value["manualControlReturned"]), literalTrue(value["privateContextEstablished"]), literalTrue(value["deliveryProven"]) else { throw Refusal.refused }
        let common = ["version", "type", "operation", "session", "manualControlReturned", "privateContextEstablished", "deliveryProven"]
        if operation == "receive" {
            try fields(value, common + ["fingerprint", "expiresAt"])
            guard let fingerprint = value["fingerprint"] as? String, matches(fingerprint, "^[0-9a-f]{64}$"),
                  let expiration = value["expiresAt"] as? String else { throw Refusal.protocol }
            let date = try dateOf(expiration)
            guard date > Date(), date.timeIntervalSinceNow <= 86_400 else { throw Refusal.refused }
            self.fingerprint = fingerprint; self.expires = date
        } else {
            try fields(value, common); self.fingerprint = nil; self.expires = nil
        }
        self.operation = operation; self.session = session
    }
    func current() throws { if let expires = expires, expires <= Date() { throw Refusal.refused } }
}

private struct VaultRecord: Sendable {
    var pkcs8: Data
    let fingerprint: String
    init(_ value: [String: Any], fixture: Bool = false) throws {
        let expected = ["version", "type", "pkcs8", "spki", "fingerprint"] + (fixture ? [] : ["session"])
        try fields(value, expected)
        guard versionOne(value["version"]), value["type"] as? String == (fixture ? "fixture" : "store"),
              let fingerprint = value["fingerprint"] as? String, matches(fingerprint, "^[0-9a-f]{64}$") else { throw Refusal.protocol }
        let spki = try canonicalData(value["spki"], max: 2048)
        guard fingerprintOf(spki) == fingerprint else { throw Refusal.protocol }
        // Node validates the PKCS8/SPKI pair. This host does not implement ASN.1 or RSA.
        self.pkcs8 = try canonicalData(value["pkcs8"], max: 8192); self.fingerprint = fingerprint
    }
}
private protocol Vault: AnyObject, Sendable {
    func exists() throws -> Bool
    func read(_ fingerprint: String) throws -> Data
    func add(_ record: VaultRecord) throws
    func close()
}
private final class MockVault: Vault, @unchecked Sendable {
    var record: VaultRecord?
    var reads = 0, additions = 0, replacements = 0
    var race = false, refuses = false
    init(_ record: VaultRecord? = nil) { self.record = record }
    func exists() throws -> Bool { if refuses { throw Refusal.refused }; return record != nil }
    func read(_ fingerprint: String) throws -> Data {
        reads += 1
        guard !refuses, let record = record, record.fingerprint == fingerprint else { throw Refusal.refused }
        return record.pkcs8
    }
    func add(_ value: VaultRecord) throws {
        guard !refuses else { throw Refusal.refused }
        guard record == nil, !race else { throw Refusal.exists }
        additions += 1; record = value
    }
    func close() {}
}

private final class AuthResult: @unchecked Sendable {
    private let lock = NSLock()
    private var success = false
    func set(_ value: Bool) { lock.lock(); success = value; lock.unlock() }
    func get() -> Bool { lock.lock(); defer { lock.unlock() }; return success }
}
private final class RealVault: Vault, @unchecked Sendable {
    static var touches = 0
    private let context = LAContext()
    private var authenticated = false
    init() { Self.touches += 1 }
    private func presence() throws {
        if authenticated { return }
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else { throw Refusal.unavailable }
        let complete = DispatchSemaphore(value: 0), result = AuthResult()
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Autorisez l’accès sur ce Mac.") { success, _ in result.set(success); complete.signal() }
        guard complete.wait(timeout: .now() + 30) == .success, result.get() else { context.invalidate(); throw Refusal.refused }
        authenticated = true
    }
    private func query() -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "fr.aimmo.acces-prive", kSecAttrAccount: "ACC02-invitation-rsa-v1",
         kSecAttrSynchronizable: false, kSecUseDataProtectionKeychain: true, kSecUseAuthenticationContext: context]
    }
    func exists() throws -> Bool {
        try presence()
        var value = query(); value[kSecReturnAttributes] = true; value[kSecMatchLimit] = kSecMatchLimitOne
        context.interactionNotAllowed = true
        defer { context.interactionNotAllowed = false }
        let status = SecItemCopyMatching(value as CFDictionary, nil)
        if status == errSecItemNotFound { return false }
        guard status == errSecSuccess else { throw Refusal.unavailable }
        return true
    }
    func read(_ fingerprint: String) throws -> Data {
        try presence()
        var value = query(); value[kSecReturnAttributes] = true; value[kSecReturnData] = true; value[kSecMatchLimit] = kSecMatchLimitOne
        var output: CFTypeRef?
        guard SecItemCopyMatching(value as CFDictionary, &output) == errSecSuccess,
              let item = output as? [CFString: Any], let data = item[kSecValueData] as? Data,
              let generic = item[kSecAttrGeneric] as? Data, String(data: generic, encoding: .utf8) == fingerprint,
              !data.isEmpty, data.count <= 8192 else { throw Refusal.refused }
        return data
    }
    func add(_ record: VaultRecord) throws {
        try presence()
        var error: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, .userPresence, &error) else { throw Refusal.unavailable }
        var value = query(); value[kSecValueData] = record.pkcs8; value[kSecAttrGeneric] = Data(record.fingerprint.utf8)
        value[kSecAttrAccessControl] = access; value[kSecAttrLabel] = "Accès AIMMO sur ce Mac"
        let status = SecItemAdd(value as CFDictionary, nil)
        if status == errSecDuplicateItem { throw Refusal.exists }
        guard status == errSecSuccess else { throw Refusal.unavailable }
    }
    func close() { context.invalidate() }
}

private func reply(_ type: String, _ session: String) -> [String: Any] { ["version": 1, "type": type, "session": session] }
private func command(_ value: [String: Any], type: String, session: String, extra: [String] = []) throws {
    try fields(value, ["version", "type", "session"] + extra)
    guard versionOne(value["version"]), value["type"] as? String == type, sessionOf(value) == session else { throw Refusal.protocol }
}
private func displayURL(_ value: [String: Any], session: String) throws -> String {
    try command(value, type: "display", session: session, extra: ["url"])
    guard let text = value["url"] as? String, text.utf8.count <= 192, text.hasPrefix(appPrefix),
          matches(String(text.dropFirst(appPrefix.count)), "^[A-Za-z0-9_-]{43}$") else { throw Refusal.protocol }
    return text
}

private func qrImage(_ text: String) throws -> CGImage {
    guard let filter = CIFilter(name: "CIQRCodeGenerator") else { throw Refusal.unavailable }
    filter.setValue(Data(text.utf8), forKey: "inputMessage"); filter.setValue("M", forKey: "inputCorrectionLevel")
    guard let output = filter.outputImage else { throw Refusal.unavailable }
    let image = output.transformed(by: CGAffineTransform(scaleX: 6, y: 6))
    let context = CIContext(options: [.useSoftwareRenderer: true, .cacheIntermediates: false])
    guard let result = context.createCGImage(image, from: image.extent) else { throw Refusal.unavailable }
    return result
}
private func pureQRProof() -> Bool {
    let text = appPrefix + String(repeating: "x", count: 43)
    do {
        let image = try qrImage(text)
        let request = VNDetectBarcodesRequest(); request.symbologies = [.qr]
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        return request.results?.count == 1 && request.results?.first?.payloadStringValue == text
    } catch { return false }
}

private func proofSession(_ io: FrameIO) -> Int32 {
    var session: String?
    do {
        var first = try io.receive()
        let vault = MockVault()
        if first["type"] as? String == "fixture" { vault.record = try VaultRecord(first, fixture: true); first = try io.receive() }
        session = sessionOf(first)
        let open = try OpenMessage(first)
        if open.operation == "initialize" {
            guard try !vault.exists() else { throw Refusal.exists }
            try io.send(reply("absent", open.session))
            let input = try io.receive(); try command(input, type: "store", session: open.session, extra: ["pkcs8", "spki", "fingerprint"])
            try vault.add(VaultRecord(input)); try io.send(reply("stored", open.session))
        } else {
            var value = reply("key", open.session); value["pkcs8"] = try vault.read(open.fingerprint!).base64EncodedString()
            try io.send(value)
            let input = try io.receive()
            if input["type"] as? String == "cancel" { try command(input, type: "cancel", session: open.session); throw Refusal.cancelled }
            _ = try displayURL(input, session: open.session); try open.current()
            try io.send(reply("shown", open.session)); try io.send(reply("closed", open.session))
        }
        return 0
    } catch {
        if let session = session { var value = reply("error", session); value["code"] = (error as? Refusal ?? .protocol).rawValue; try? io.send(value) }
        return 1
    }
}

// The real window and the headless proofs use this same clock/event/state controller.
@MainActor
private final class Cancellation {
    private var action: (() -> Void)?
    init(_ action: @escaping () -> Void) { self.action = action }
    func cancel() { let action = self.action; self.action = nil; action?() }
}
@MainActor
private protocol PrivateClock {
    var now: Date { get }
    var uptime: TimeInterval { get }
    func schedule(after: TimeInterval, _ action: @escaping @MainActor () -> Void) -> Cancellation
}
@MainActor
private final class SystemClock: PrivateClock {
    var now: Date { Date() }
    var uptime: TimeInterval { ProcessInfo.processInfo.systemUptime }
    func schedule(after: TimeInterval, _ action: @escaping @MainActor () -> Void) -> Cancellation {
        let timer = Timer(timeInterval: after, repeats: false) { _ in MainActor.assumeIsolated { action() } }
        RunLoop.main.add(timer, forMode: .common)
        return Cancellation { timer.invalidate() }
    }
}
private enum PrivateEvent: String, CaseIterable {
    case locked, sleep, inactive, sessionInactive = "session-inactive", windowClosed = "window-closed"
    case controllerLost = "controller-lost", cancel, terminate
}
@MainActor
private protocol PrivateEvents {
    func observe(_ event: PrivateEvent, _ action: @escaping @MainActor () -> Void) -> Cancellation
}
@MainActor
private final class SystemEvents: PrivateEvents {
    private weak var window: AnyObject?
    private let base: NotificationCenter
    private let workspace: NotificationCenter
    private let distributed: NotificationCenter
    private var manual: [PrivateEvent: @MainActor () -> Void] = [:]
    init(_ window: AnyObject?, base: NotificationCenter = .default,
         workspace: NotificationCenter = NSWorkspace.shared.notificationCenter,
         distributed: NotificationCenter = DistributedNotificationCenter.default()) {
        self.window = window; self.base = base; self.workspace = workspace; self.distributed = distributed
    }
    func post(_ event: PrivateEvent) { manual[event]?() }
    func observe(_ event: PrivateEvent, _ action: @escaping @MainActor () -> Void) -> Cancellation {
        let center: NotificationCenter
        let name: Notification.Name
        let object: Any?
        switch event {
        case .locked: center = distributed; name = Notification.Name("com.apple.screenIsLocked"); object = nil
        case .sleep: center = workspace; name = NSWorkspace.willSleepNotification; object = nil
        case .sessionInactive: center = workspace; name = NSWorkspace.sessionDidResignActiveNotification; object = nil
        case .windowClosed: center = base; name = NSWindow.willCloseNotification; object = window
        case .inactive, .controllerLost, .cancel, .terminate:
            manual[event] = action
            return Cancellation { [weak self] in self?.manual[event] = nil }
        }
        let observer = center.addObserver(forName: name, object: object, queue: .main) { _ in MainActor.assumeIsolated { action() } }
        return Cancellation { center.removeObserver(observer) }
    }
}
@MainActor
private final class PrivateLifecycle {
    private let clock: PrivateClock
    private let events: PrivateEvents
    private let expires: Date?
    private let hide: () -> Void
    private let ended: (Refusal?, Bool) -> Void
    private var timer: Cancellation?
    private var observations: [Cancellation] = []
    private var deadline: TimeInterval?
    private var listening = false
    private(set) var alive = true
    private(set) var generation = 0
    private(set) var started = false
    private(set) var pending = false
    private(set) var shown = false
    init(clock: PrivateClock, events: PrivateEvents, expires: Date?, hide: @escaping () -> Void, ended: @escaping (Refusal?, Bool) -> Void) {
        self.clock = clock; self.events = events; self.expires = expires; self.hide = hide; self.ended = ended
    }
    func start() {
        guard alive, !listening else { return }; listening = true
        observations = PrivateEvent.allCases.map { event in events.observe(event) { [weak self] in self?.finish(.cancelled) } }
        arm()
    }
    private func arm() {
        timer?.cancel()
        let delay = min(60, expires?.timeIntervalSince(clock.now) ?? 60)
        guard delay > 0 else { finish(shown ? nil : .timeout); return }
        deadline = clock.uptime + delay
        timer = clock.schedule(after: delay) { [weak self] in
            guard let self = self else { return }; self.finish(self.shown ? nil : .timeout)
        }
    }
    private func current() -> Bool {
        guard alive, listening else { return false }
        if (deadline.map { clock.uptime >= $0 } ?? true) || (expires.map { clock.now >= $0 } ?? false) {
            finish(shown ? nil : .timeout); return false
        }
        return true
    }
    func accepts(_ generation: Int) -> Bool { current() && self.generation == generation }
    func begin() -> Int? {
        guard current(), !started else { return nil }; started = true; pending = true; return generation
    }
    func ready(_ generation: Int) -> Bool {
        guard accepts(generation), started, pending else { return false }; pending = false; return true
    }
    func storing() -> Int? {
        guard current(), started, !pending, !shown else { return nil }; pending = true; return generation
    }
    func stored(_ generation: Int) -> Bool {
        guard accepts(generation), started, pending else { return false }; pending = false; return true
    }
    func display(_ draw: () throws -> Void) rethrows -> Bool {
        guard current(), started, !pending, !shown else { return false }
        try draw(); shown = true; arm(); return alive
    }
    func finish(_ failure: Refusal?) {
        guard alive else { return }; alive = false; generation += 1
        timer?.cancel(); timer = nil; observations.forEach { $0.cancel() }; observations.removeAll()
        hide(); ended(failure, shown)
    }
}

@MainActor
private final class ProofClock: PrivateClock {
    private final class Task {
        let deadline: TimeInterval
        let action: @MainActor () -> Void
        var cancelled = false
        init(_ deadline: TimeInterval, _ action: @escaping @MainActor () -> Void) { self.deadline = deadline; self.action = action }
    }
    var now = Date(timeIntervalSince1970: 2_000_000_000)
    var uptime: TimeInterval = 1000
    private var tasks: [Task] = []
    func schedule(after: TimeInterval, _ action: @escaping @MainActor () -> Void) -> Cancellation {
        let task = Task(uptime + after, action); tasks.append(task)
        return Cancellation { task.cancelled = true }
    }
    func advance(_ seconds: TimeInterval) {
        now.addTimeInterval(seconds); uptime += seconds
        while let task = tasks.first(where: { !$0.cancelled && $0.deadline <= uptime }) { task.cancelled = true; task.action() }
    }
}
@MainActor
private final class ProofEvents: PrivateEvents {
    private let base = NotificationCenter(), workspace = NotificationCenter(), distributed = NotificationCenter()
    private let window = NSObject()
    private lazy var source = SystemEvents(window, base: base, workspace: workspace, distributed: distributed)
    private(set) var registered = Set<PrivateEvent>()
    func observe(_ event: PrivateEvent, _ action: @escaping @MainActor () -> Void) -> Cancellation {
        registered.insert(event)
        let observation = source.observe(event, action)
        return Cancellation { [weak self] in observation.cancel(); self?.registered.remove(event) }
    }
    func post(_ event: PrivateEvent) {
        // Independent expected AppKit names exercise SystemEvents' actual registrations without a real window.
        switch event {
        case .locked: distributed.post(name: Notification.Name("com.apple.screenIsLocked"), object: nil)
        case .sleep: workspace.post(name: NSWorkspace.willSleepNotification, object: nil)
        case .sessionInactive: workspace.post(name: NSWorkspace.sessionDidResignActiveNotification, object: nil)
        case .windowClosed: base.post(name: NSWindow.willCloseNotification, object: window)
        case .inactive, .controllerLost, .cancel, .terminate: source.post(event)
        }
    }
}
@MainActor
private func systemClockProof() -> Bool {
    // Real Foundation scheduling in an additional common mode, without creating NSApplication or a window.
    let mode = RunLoop.Mode("ACC02HeadlessProof")
    CFRunLoopAddCommonMode(CFRunLoopGetMain(), CFRunLoopMode(rawValue: mode.rawValue as CFString))
    let clock = SystemClock()
    var fired = false, cancelledFired = false, drained = false
    let live = clock.schedule(after: 0.01) { fired = true }
    let cancelled = clock.schedule(after: 0.01) { cancelledFired = true }; cancelled.cancel()
    let sentinel = clock.schedule(after: 0.02) { drained = true }
    let stop = Date().addingTimeInterval(0.2)
    while !drained && Date() < stop { _ = RunLoop.main.run(mode: mode, before: stop) }
    live.cancel(); sentinel.cancel()
    return fired && drained && !cancelledFired
}
@MainActor
private func lifecycleProof(_ scenario: String) -> Bool {
    let clock = ProofClock(), events = ProofEvents()
    let expires = scenario.hasPrefix("expires-") ? clock.now.addingTimeInterval(12) : clock.now.addingTimeInterval(600)
    var hidden = 0, ended = 0, drawings = 0
    let controller = PrivateLifecycle(clock: clock, events: events, expires: expires, hide: { hidden += 1 }, ended: { _, _ in ended += 1 })
    controller.start()
    guard events.registered == Set(PrivateEvent.allCases) else { return false }
    let generation = controller.generation
    if scenario != "idle-60" {
        guard controller.begin() == generation, controller.begin() == nil,
              !controller.accepts(generation + 1), !controller.ready(generation + 1), !controller.stored(generation + 1) else { return false }
        if scenario.hasSuffix("shown") || scenario == "shown-60" {
            guard controller.ready(generation) else { return false }
            clock.advance(10)
            guard controller.display({ drawings += 1 }) else { return false }
        }
    }
    if scenario == "idle-60" || scenario == "shown-60" {
        clock.advance(59)
        guard controller.alive, hidden == 0 else { return false }
        clock.advance(1)
    } else if scenario.hasPrefix("expires-") {
        // A displayed QR has only two seconds left: display must not extend the invitation TTL.
        clock.advance(scenario.hasSuffix("shown") ? 1 : 11)
        guard controller.alive, hidden == 0 else { return false }
        clock.advance(1)
    } else if scenario == "clock-jump" || scenario == "clock-jump-shown" {
        clock.now.addTimeInterval(601)
        if scenario == "clock-jump" { guard !controller.ready(generation) else { return false } }
        else { guard !controller.display({ drawings += 1 }) else { return false } }
    } else {
        let suffix = scenario.hasSuffix("-pending") ? "-pending" : "-shown"
        guard let event = PrivateEvent(rawValue: String(scenario.dropLast(suffix.count))) else { return false }
        events.post(event)
    }
    let before = drawings
    guard !controller.alive, hidden == 1, ended == 1,
          !controller.accepts(generation), controller.begin() == nil, !controller.ready(generation),
          controller.storing() == nil, !controller.stored(generation),
          !controller.display({ drawings += 1 }), drawings == before else { return false }
    // Already queued timers, duplicate events and replies cannot display or finish a second time.
    clock.advance(1000); PrivateEvent.allCases.forEach { events.post($0) }; controller.finish(.cancelled)
    return hidden == 1 && ended == 1 && drawings == before && events.registered.isEmpty
}
private let lifecycleScenarios = ["idle-60", "shown-60", "expires-pending", "expires-shown", "clock-jump", "clock-jump-shown",
    "locked-pending", "locked-shown", "sleep-pending", "sleep-shown", "inactive-pending", "inactive-shown",
    "session-inactive-pending", "session-inactive-shown", "window-closed-pending", "window-closed-shown",
    "controller-lost-pending", "controller-lost-shown", "cancel-pending", "cancel-shown", "terminate-pending", "terminate-shown"]

@MainActor
private final class LiveController: NSObject, NSApplicationDelegate {
    private let io: FrameIO
    private let open: OpenMessage
    private var window: NSWindow?
    private var button: NSButton?
    private var image: NSImageView?
    private var vault: Vault?
    private var events: SystemEvents?
    private var lifetime: PrivateLifecycle?
    init(_ io: FrameIO, _ open: OpenMessage) { self.io = io; self.open = open }
    func applicationDidFinishLaunching(_ notification: Notification) {
        let view = NSView(frame: NSRect(x: 0, y: 0, width: 400, height: 480))
        let title = NSTextField(labelWithString: "Scannez avec votre iPhone")
        title.frame = NSRect(x: 24, y: 432, width: 352, height: 28); title.alignment = .center
        let button = NSButton(title: "Continuer sur ce Mac", target: self, action: #selector(begin))
        button.frame = NSRect(x: 80, y: 185, width: 240, height: 44)
        let cancel = NSButton(title: "Fermer", target: self, action: #selector(cancel))
        cancel.frame = NSRect(x: 144, y: 20, width: 112, height: 32); cancel.keyEquivalent = "\u{1b}"
        view.addSubview(title); view.addSubview(button); view.addSubview(cancel); self.button = button
        let window = NSWindow(contentRect: view.frame, styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window.title = "AIMMO"; window.contentView = view; window.isRestorable = false
        window.isReleasedWhenClosed = false; window.center(); self.window = window
        let events = SystemEvents(window); self.events = events
        let lifetime = PrivateLifecycle(clock: SystemClock(), events: events, expires: open.expires,
            hide: { [weak self] in self?.clearDisplay() }, ended: { [weak self] failure, shown in self?.complete(failure, shown) })
        self.lifetime = lifetime; lifetime.start()
        window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
        let io = self.io
        DispatchQueue.global().async { [weak self] in
            do {
                while true { let message = try io.receive(timeout: 65); DispatchQueue.main.async { self?.receive(message) } }
            } catch { DispatchQueue.main.async { self?.events?.post(.controllerLost) } }
        }
    }
    @objc private func cancel() { events?.post(.cancel) }
    @objc private func begin() {
        guard let generation = lifetime?.begin() else { return }
        do { try open.current() } catch { finish(.refused); return }
        button?.isEnabled = false
        let vault = RealVault(); self.vault = vault
        let operation = open.operation, fingerprint = open.fingerprint
        DispatchQueue.global().async { [weak self] in
            do {
                if operation == "initialize" {
                    guard try !vault.exists() else { throw Refusal.exists }
                    DispatchQueue.main.async { self?.ready(nil, generation) }
                } else {
                    let data = try vault.read(fingerprint!)
                    DispatchQueue.main.async { self?.ready(data, generation) }
                }
            } catch { DispatchQueue.main.async { self?.finish(error as? Refusal ?? .unavailable) } }
        }
    }
    private func ready(_ data: Data?, _ generation: Int) {
        guard lifetime?.ready(generation) == true else { return }
        do {
            try open.current()
            guard NSApp.isActive else { throw Refusal.cancelled }
            if open.operation == "initialize" { try io.send(reply("absent", open.session)) }
            else { var value = reply("key", open.session); value["pkcs8"] = data!.base64EncodedString(); try io.send(value) }
        } catch { finish(error as? Refusal ?? .protocol) }
    }
    private func receive(_ value: [String: Any]) {
        guard let lifetime = lifetime, lifetime.accepts(lifetime.generation) else { return }
        do {
            if value["type"] as? String == "cancel" { try command(value, type: "cancel", session: open.session); finish(.cancelled); return }
            guard lifetime.started, !lifetime.pending else { throw Refusal.protocol }
            try open.current()
            if open.operation == "initialize" {
                try command(value, type: "store", session: open.session, extra: ["pkcs8", "spki", "fingerprint"])
                let record = try VaultRecord(value)
                guard let generation = lifetime.storing() else { throw Refusal.protocol }
                let vault = self.vault!
                DispatchQueue.global().async { [weak self] in
                    do { try vault.add(record); DispatchQueue.main.async { self?.stored(generation) } }
                    catch { DispatchQueue.main.async { self?.finish(error as? Refusal ?? .unavailable) } }
                }
            } else {
                guard !lifetime.shown, NSApp.isActive else { throw Refusal.protocol }
                let text = try displayURL(value, session: open.session)
                let cgImage = try qrImage(text)
                let image = NSImageView(frame: NSRect(x: 24, y: 68, width: 352, height: 352))
                image.image = NSImage(cgImage: cgImage, size: NSSize(width: cgImage.width, height: cgImage.height))
                image.imageScaling = .scaleProportionallyUpOrDown; image.setAccessibilityLabel("Code temporaire")
                guard lifetime.display({
                    window?.contentView?.addSubview(image); self.image = image; button?.removeFromSuperview()
                }) else { return }
                try io.send(reply("shown", open.session))
            }
        } catch { finish(error as? Refusal ?? .protocol) }
    }
    private func stored(_ generation: Int) { guard lifetime?.stored(generation) == true else { return }; do { try io.send(reply("stored", open.session)); finish(nil) } catch { finish(.cancelled) } }
    func applicationDidResignActive(_ notification: Notification) { events?.post(.inactive) }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply { events?.post(.terminate); return .terminateCancel }
    private func finish(_ failure: Refusal?) { lifetime?.finish(failure) }
    private func clearDisplay() {
        vault?.close()
        image?.image = nil; image?.removeFromSuperview(); image = nil; window?.orderOut(nil)
    }
    private func complete(_ failure: Refusal?, _ shown: Bool) {
        if shown { try? io.send(reply("closed", open.session)) }
        else if let failure = failure { var value = reply("error", open.session); value["code"] = failure.rawValue; try? io.send(value) }
        Darwin.exit(failure == nil ? 0 : 1)
    }
}

@MainActor
private func pureProof() -> Int32 {
    let record = try! VaultRecord(["version": 1, "type": "fixture", "pkcs8": Data("invented private bytes".utf8).base64EncodedString(),
                                  "spki": Data("invented public bytes".utf8).base64EncodedString(), "fingerprint": fingerprintOf(Data("invented public bytes".utf8))], fixture: true)
    let vault = MockVault(); var double = false
    do {
        let absent = try !vault.exists(); try vault.add(record)
        let read = try vault.read(record.fingerprint)
        var duplicate = false; do { try vault.add(record) } catch { duplicate = true }
        let race = MockVault(); race.race = true
        var refusedRace = false; do { try race.add(record) } catch { refusedRace = true }
        let refused = MockVault(); refused.refuses = true
        var denied = false; do { _ = try refused.read(record.fingerprint) } catch { denied = true }
        double = absent && read == record.pkcs8 && duplicate && refusedRace && denied && vault.additions == 1 && vault.replacements == 0
    } catch { double = false }
    var frameClosed = false
    do { _ = try OpenMessage(["version": 1, "type": "open", "operation": "initialize", "session": String(repeating: "a", count: 32), "manualControlReturned": 1, "privateContextEstablished": true, "deliveryProven": true]) }
    catch { frameClosed = true }
    let result: [String: Bool] = ["qrRoundTrip": pureQRProof(), "vaultDouble": double, "framesClosed": frameClosed,
                                "lifecycleClosed": systemClockProof() && lifecycleScenarios.allSatisfy { lifecycleProof($0) }, "noWindow": NSApp == nil, "realVaultUntouched": RealVault.touches == 0]
    do { try FrameIO().send(result) } catch { return 1 }
    return result.values.allSatisfy { $0 } ? 0 : 1
}

signal(SIGPIPE, SIG_IGN)
let arguments = Array(CommandLine.arguments.dropFirst())
if arguments == ["--proof"] { Darwin.exit(MainActor.assumeIsolated { pureProof() }) }
if arguments.count == 2, arguments[0] == "--proof-lifecycle", lifecycleScenarios.contains(arguments[1]) {
    let status: Int32 = MainActor.assumeIsolated {
        let result: [String: Bool] = ["checksPassed": lifecycleProof(arguments[1]), "noWindow": NSApp == nil, "realVaultUntouched": RealVault.touches == 0]
        do { try FrameIO().send(result) } catch { return 1 }
        return result.values.allSatisfy { $0 } ? 0 : 1
    }
    Darwin.exit(status)
}
do {
    guard arguments == ["--session"] || arguments == ["--proof-fd"] else { throw Refusal.protocol }
    let io = try FrameIO()
    if arguments == ["--proof-fd"] { Darwin.exit(proofSession(io)) }
    let value = try io.receive()
    let session = sessionOf(value)
    do {
        let open = try OpenMessage(value)
        MainActor.assumeIsolated {
            let app = NSApplication.shared
            let controller = LiveController(io, open)
            app.setActivationPolicy(.regular); app.delegate = controller
            withExtendedLifetime(controller) { app.run() }
        }
        Darwin.exit(1)
    } catch {
        if let session = session { var reply: [String: Any] = ["version": 1, "type": "error", "session": session]; reply["code"] = (error as? Refusal ?? .protocol).rawValue; try? io.send(reply) }
        Darwin.exit(1)
    }
} catch { Darwin.exit(1) }
