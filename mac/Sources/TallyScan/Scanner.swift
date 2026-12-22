import Foundation
import ImageCaptureCore
import UniformTypeIdentifiers

/// Finds scanners on USB and makes one scan of the full glass at 300 dpi.
final class Scanner: NSObject, ObservableObject, ICDeviceBrowserDelegate, ICScannerDeviceDelegate {
    @Published var devices: [ICScannerDevice] = []
    @Published var chosen: ICScannerDevice?
    @Published var busy = false

    private let browser = ICDeviceBrowser()
    private var finish: ((Result<[URL], Error>) -> Void)?
    private var files: [URL] = []
    private var watchdog: Timer?
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("TallyScan", isDirectory: true)

    struct Problem: LocalizedError { let errorDescription: String? }

    override init() {
        super.init()
        browser.delegate = self
        browser.browsedDeviceTypeMask = ICDeviceTypeMask(rawValue: ICDeviceTypeMask.scanner.rawValue | ICDeviceLocationTypeMask.local.rawValue) ?? .scanner
    }
    func start() { browser.start() }

    func scan(_ done: @escaping (Result<[URL], Error>) -> Void) {
        guard !busy, let device = chosen else { return }
        busy = true; files = []; finish = done
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        device.delegate = self
        wait(60)
        if device.hasOpenSession { select(device) } else { device.requestOpenSession() }
    }

    /// Without this, a scanner that stops answering would block the app.
    private func wait(_ seconds: TimeInterval) {
        watchdog?.invalidate()
        watchdog = Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { [weak self] _ in
            self?.chosen?.cancelScan()
            self?.end(.failure(Problem(errorDescription: L("The scanner does not answer. Unplug it, plug it in and try again.", "De scanner antwoordt niet. Trek de kabel uit, steek hem weer in en probeer opnieuw."))))
        }
    }
    private func end(_ result: Result<[URL], Error>) {
        watchdog?.invalidate()
        busy = false
        let f = finish; finish = nil
        f?(result)
    }
    private func select(_ device: ICScannerDevice) {
        if device.selectedFunctionalUnit.type == .flatbed { begin(device) } else { device.requestSelect(.flatbed) }
    }
    private func begin(_ device: ICScannerDevice) {
        let unit = device.selectedFunctionalUnit
        unit.measurementUnit = .inches
        unit.scanArea = NSRect(origin: .zero, size: unit.physicalSize)
        let all = unit.supportedResolutions
        unit.resolution = all.contains(300) ? 300 : (all.integerGreaterThan(300) ?? all.last ?? 300)
        unit.pixelDataType = .RGB
        unit.bitDepth = .depth8Bits
        device.transferMode = .fileBased
        device.downloadsDirectory = folder
        device.documentName = "scan-\(UUID().uuidString)"
        device.documentUTI = UTType.jpeg.identifier
        wait(180)
        device.requestScan()
    }

    // MARK: scanners that come and go
    func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
        guard let s = device as? ICScannerDevice else { return }
        devices.append(s)
        if chosen == nil { chosen = s }
    }
    func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) { gone(device) }
    func didRemove(_ device: ICDevice) { gone(device) }
    private func gone(_ device: ICDevice) {
        devices.removeAll { $0 === device }
        guard chosen === device else { return }
        chosen = devices.first
        if busy { end(.failure(Problem(errorDescription: L("The scanner is disconnected.", "De scanner is losgekoppeld.")))) }
    }

    // MARK: one scan
    func device(_ device: ICDevice, didOpenSessionWithError error: Error?) { if let error, busy { end(.failure(error)) } }
    func deviceDidBecomeReady(_ device: ICDevice) { if busy, let s = device as? ICScannerDevice { select(s) } }
    func device(_ device: ICDevice, didCloseSessionWithError error: Error?) {}
    func device(_ device: ICDevice, didEncounterError error: Error?) { if let error, busy { end(.failure(error)) } }
    func scannerDevice(_ scanner: ICScannerDevice, didSelect functionalUnit: ICScannerFunctionalUnit, error: Error?) {
        guard busy else { return }
        if let error { end(.failure(error)) } else { begin(scanner) }
    }
    func scannerDevice(_ scanner: ICScannerDevice, didScanTo url: URL) { files.append(url) }
    func scannerDevice(_ scanner: ICScannerDevice, didCompleteScanWithError error: Error?) {
        guard busy else { return }
        if let error { end(.failure(error)) } else { end(.success(files)) }
    }
}
