import AppKit
import WebKit

func L(_ en: String, _ nl: String) -> String { (Locale.preferredLanguages.first ?? "nl").hasPrefix("nl") ? nl : en }

/// The Tally site inside the app, and the way to the NAS.
@MainActor
final class Model: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    @Published var address = UserDefaults.standard.string(forKey: "address") ?? ""
    @Published var message = ""
    @Published var failed = false      // the message is about a problem
    @Published var reading = false
    @Published var waiting = 0         // receipts that are not on the NAS yet
    @Published var unreachable = false

    let web: WKWebView
    private let queue = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Tally Scan/queue", isDirectory: true)
    private var sending = false
    private var timer: Timer?

    override init() {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = .default()
        web = WKWebView(frame: .zero, configuration: c)
        super.init()
        web.navigationDelegate = self
        web.uiDelegate = self
        try? FileManager.default.createDirectory(at: queue, withIntermediateDirectories: true)
        count()
        timer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in Task { @MainActor in if (self?.waiting ?? 0) > 0 { await self?.send() } } }
    }

    var base: URL? {
        var s = address.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty { return nil }
        if !s.contains("://") { s = (s.contains(".ts.net") ? "https://" : "http://") + s }
        guard let u = URL(string: s), let host = u.host, !host.isEmpty else { return nil }
        var c = URLComponents(); c.scheme = u.scheme; c.host = host; c.port = u.port
        return c.url
    }
    func setAddress(_ s: String) {
        address = s
        UserDefaults.standard.set(s, forKey: "address")
        load()
    }
    func load(_ hash: String = "") {
        guard let base else { return }
        unreachable = false
        web.load(URLRequest(url: URL(string: base.absoluteString + "/" + hash)!, timeoutInterval: 10))
    }
    func start() {
        // The automatic check on GitHub signs in with this; in normal use the variable does not exist.
        if let token = ProcessInfo.processInfo.environment["TALLY_SESSION"], let host = base?.host,
           let cookie = HTTPCookie(properties: [.name: "tally", .value: token, .domain: host, .path: "/"]) {
            web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { self.load() }
        } else { load() }
        Task { await send() }
    }
    private func say(_ s: String, problem: Bool = false) { message = s; failed = problem }

    // MARK: from picture to NAS
    func add(_ files: [URL], deleteAfter: Bool = false) {
        reading = true
        say(L("Reading the receipts… The first time takes about a minute.", "De bonnen worden gelezen… De eerste keer duurt dat ongeveer een minuut."))
        let queue = queue
        Task {
            let result: Result<Int, Error> = await Task.detached(priority: .userInitiated) {
                do {
                    var n = 0
                    for f in files {
                        let mine = f.startAccessingSecurityScopedResource()
                        defer { if mine { f.stopAccessingSecurityScopedResource() } }
                        for image in Reader.images(at: f) {
                            for r in try await Reader.receipts(in: image) {
                                try JSONEncoder().encode(r).write(to: queue.appendingPathComponent("\(UUID().uuidString.lowercased()).json"), options: .atomic)
                                n += 1
                            }
                        }
                        if deleteAfter { try? FileManager.default.removeItem(at: f) }
                    }
                    return .success(n)
                } catch { return .failure(error) }
            }.value
            reading = false
            count()
            switch result {
            case .failure(let e): say(e.localizedDescription, problem: true)
            case .success(0): say(L("No receipt found. Put it with the text side on the glass and try again.", "Geen bon gevonden. Leg hem met de tekst naar het glas en probeer opnieuw."), problem: true)
            case .success(let n):
                say(n == 1 ? L("1 receipt read.", "1 bon gelezen.") : L("\(n) receipts read.", "\(n) bonnen gelezen."))
                await send(show: true)
            }
        }
    }
    private func pending() -> [URL] {
        ((try? FileManager.default.contentsOfDirectory(at: queue, includingPropertiesForKeys: [.creationDateKey])) ?? []).filter { $0.pathExtension == "json" }
            .sorted { ((try? $0.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .now) < ((try? $1.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .now) }
    }
    private func count() { waiting = pending().count }

    func send(show: Bool = false) async {
        guard !sending, let base else { return }
        sending = true
        defer { sending = false; count() }
        let cookies = await web.configuration.websiteDataStore.httpCookieStore.allCookies()
        guard let c = cookies.first(where: { $0.name == "tally" && $0.domain == base.host }) else {
            if show { say(L("Sign in to Tally below. The receipts wait on this Mac.", "Meld je hieronder aan bij Tally. De bonnen wachten op deze Mac."), problem: true) }
            return
        }
        var first: String?
        for file in pending() {
            let id = file.deletingPathExtension().lastPathComponent
            guard let body = try? Data(contentsOf: file) else { continue }
            var r = URLRequest(url: base.appendingPathComponent("api/scans/\(id)"), timeoutInterval: 60)
            r.httpMethod = "PUT"
            r.httpShouldHandleCookies = false
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.setValue("tally=\(c.value)", forHTTPHeaderField: "Cookie")
            r.httpBody = body
            do {
                let (_, answer) = try await URLSession.shared.data(for: r)
                switch (answer as? HTTPURLResponse)?.statusCode ?? 0 {
                case 200: try? FileManager.default.removeItem(at: file); if first == nil { first = id }; if failed { say("") }
                case 401: say(L("Sign in to Tally below. The receipts wait on this Mac.", "Meld je hieronder aan bij Tally. De bonnen wachten op deze Mac."), problem: true); return
                case 404: say(L("Tally on the NAS is too old. Install version 1.1.1 or later. The receipts wait on this Mac.", "Tally op de NAS is te oud. Installeer versie 1.1.1 of nieuwer. De bonnen wachten op deze Mac."), problem: true); return
                case let s: say(L("Tally refused a receipt (code \(s)).", "Tally weigerde een bon (code \(s))."), problem: true); return
                }
            } catch {
                say(L("No connection to the NAS. The receipts wait on this Mac.", "Geen verbinding met de NAS. De bonnen wachten op deze Mac."), problem: true)
                return
            }
        }
        if show, let first { load("#/scan/\(first)"); web.reload() }
    }

    // MARK: the site
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { if (e as NSError).code != NSURLErrorCancelled { unreachable = true } }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { unreachable = false; Task { await send() } }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        if a.shouldPerformDownload { return .download }
        if let u = a.request.url, let host = u.host, host != base?.host { NSWorkspace.shared.open(u); return .cancel }
        return .allow
    }
    func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String) async -> URL? {
        let p = NSSavePanel(); p.nameFieldStringValue = name
        guard p.runModal() == .OK, let u = p.url else { return nil }
        try? FileManager.default.removeItem(at: u) // the panel asked before replacing
        return u
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo) async -> Bool {
        let a = NSAlert(); a.messageText = m
        a.addButton(withTitle: "OK"); a.addButton(withTitle: L("Cancel", "Annuleer"))
        return a.runModal() == .alertFirstButtonReturn
    }
}
