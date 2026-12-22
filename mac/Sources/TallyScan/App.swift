import SwiftUI
import UniformTypeIdentifiers
import WebKit

@main
enum Main {
    static func main() {
        // tallyscan --read <image>: prints what is read, for the automatic check.
        let a = CommandLine.arguments
        if a.count == 3, a[1] == "--read" {
            do {
                let found = try Reader.images(at: URL(fileURLWithPath: a[2])).flatMap { try Reader.receipts(in: $0) }
                print(String(data: try JSONEncoder().encode(found.map(\.text)), encoding: .utf8)!)
            } catch { print(error); exit(1) }
            return
        }
        if a.count == 3, a[1] == "--read-old" { // temporary: compare with version 1.0.0
            let f = Reader.images(at: URL(fileURLWithPath: a[2])).flatMap { (try? Reader.recognise($0)) ?? [] }
            print("OLD WAY:", f.count, f.map(\.piece.t)); return
        }
        TallyScanApp.main()
    }
}

final class Delegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
}

struct TallyScanApp: App {
    @NSApplicationDelegateAdaptor(Delegate.self) var delegate
    @StateObject private var model = Model()
    @StateObject private var scanner = Scanner()
    @State private var opening = false
    @State private var editing = false

    var body: some Scene {
        Window("Tally Scan", id: "main") {
            MainView(model: model, scanner: scanner, opening: $opening, editing: $editing)
                .frame(minWidth: 760, minHeight: 560)
                .onAppear { scanner.start(); model.start() }
                .onOpenURL { model.add([$0]) }
        }
        .defaultSize(width: 1240, height: 880)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button(L("Scan", "Scan")) { scan(model, scanner) }.keyboardShortcut("r").disabled(scanner.chosen == nil || scanner.busy || model.reading)
                Button(L("Open Images…", "Open afbeeldingen…")) { opening = true }.keyboardShortcut("o").disabled(model.reading)
            }
            CommandGroup(replacing: .appSettings) { Button(L("Address of Tally…", "Adres van Tally…")) { editing = true }.keyboardShortcut(",") }
            CommandGroup(after: .toolbar) { Button(L("Reload", "Laad opnieuw")) { model.load() } }
        }
    }
}

@MainActor func scan(_ model: Model, _ scanner: Scanner) {
    model.message = ""
    scanner.scan { result in
        Task { @MainActor in
            switch result {
            case .success(let files): model.add(files, deleteAfter: true)
            case .failure(let e): model.message = e.localizedDescription; model.failed = true
            }
        }
    }
}

struct MainView: View {
    @ObservedObject var model: Model
    @ObservedObject var scanner: Scanner
    @Binding var opening: Bool
    @Binding var editing: Bool

    var body: some View {
        VStack(spacing: 0) {
            if !model.message.isEmpty || model.waiting > 0 { status }
            if model.base == nil { AddressView(model: model) {} } else if model.unreachable {
                VStack(spacing: 12) {
                    Text(L("Tally does not answer", "Tally antwoordt niet")).font(.title2.bold())
                    Text(L("Check that the NAS is on and that the address is correct. If you use the Tailscale address, check that Tailscale is on.", "Kijk of de NAS aan staat en of het adres klopt. Gebruik je het Tailscale-adres, kijk dan of Tailscale aan staat."))
                        .multilineTextAlignment(.center).frame(maxWidth: 420)
                    HStack { Button(L("Change Address…", "Wijzig adres…")) { editing = true }; Button(L("Try Again", "Probeer opnieuw")) { model.load() }.keyboardShortcut(.defaultAction) }
                }.frame(maxWidth: .infinity, maxHeight: .infinity)
            } else { WebView(web: model.web) }
        }
        .toolbar {
            ToolbarItem(placement: .navigation) {
                if scanner.devices.count > 1 {
                    Picker(L("Scanner", "Scanner"), selection: Binding(get: { scanner.chosen?.name ?? "" }, set: { n in scanner.chosen = scanner.devices.first { $0.name == n } })) {
                        ForEach(scanner.devices.map { $0.name ?? "?" }, id: \.self) { Text($0) }
                    }
                } else { Text(scanner.chosen?.name ?? L("No scanner connected", "Geen scanner aangesloten")).foregroundStyle(.secondary).padding(.horizontal, 8) }
            }
            ToolbarItem { Button { opening = true } label: { Label(L("Open Images", "Open afbeeldingen"), systemImage: "photo.on.rectangle") }.disabled(model.reading) }
            ToolbarItem {
                Button { scan(model, scanner) } label: {
                    if scanner.busy || model.reading { ProgressView().controlSize(.small) } else { Label("Scan", systemImage: "scanner").labelStyle(.titleAndIcon) }
                }.disabled(scanner.chosen == nil || scanner.busy || model.reading).help(L("Scan the receipts on the glass", "Scan de bonnen op het glas"))
            }
        }
        .fileImporter(isPresented: $opening, allowedContentTypes: [.image, .pdf], allowsMultipleSelection: true) { if case .success(let f) = $0, !f.isEmpty { model.add(f) } }
        .dropDestination(for: URL.self) { files, _ in
            let good = files.filter { UTType(filenameExtension: $0.pathExtension).map { $0.conforms(to: .image) || $0.conforms(to: .pdf) } ?? false }
            if good.isEmpty || model.reading { return false }
            model.add(good); return true
        }
        .sheet(isPresented: $editing) { AddressView(model: model) { editing = false } }
    }

    private var status: some View {
        HStack {
            if model.failed { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange) }
            Text(model.message.isEmpty ? "" : model.message)
            Spacer()
            if model.waiting > 0 && !model.reading {
                Text(L("Waiting: \(model.waiting)", "Wacht: \(model.waiting)")).foregroundStyle(.secondary)
                Button(L("Send Now", "Verstuur nu")) { Task { await model.send(show: true) } }
            }
            if !model.message.isEmpty { Button { model.message = "" } label: { Image(systemName: "xmark") }.buttonStyle(.plain).accessibilityLabel(L("Close", "Sluit")) }
        }.padding(.horizontal, 14).padding(.vertical, 8).background(.bar)
    }
}

struct AddressView: View {
    @ObservedObject var model: Model
    let close: () -> Void
    @State private var text = ""
    @State private var wrong = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(L("Where does Tally run?", "Waar draait Tally?")).font(.title2.bold())
            Text(L("Enter the address that you use in the browser. The Tailscale address is encrypted and also works away from home.", "Vul het adres in dat je in de browser gebruikt. Het Tailscale-adres is versleuteld en werkt ook buitenshuis.")).fixedSize(horizontal: false, vertical: true)
            TextField("https://nas.tailnet.ts.net:8444", text: $text).textFieldStyle(.roundedBorder).onSubmit(save)
            if wrong { Text(L("This is not a valid address.", "Dit is geen geldig adres.")).foregroundStyle(.red) }
            HStack { Spacer(); if model.base != nil { Button(L("Cancel", "Annuleer"), action: close).keyboardShortcut(.cancelAction) }; Button(L("Save", "Bewaar"), action: save).keyboardShortcut(.defaultAction) }
        }.padding(28).frame(width: 460).frame(maxWidth: .infinity, maxHeight: .infinity).onAppear { text = model.address }
    }
    private func save() {
        let old = model.address
        model.address = text
        guard model.base != nil else { model.address = old; wrong = true; return }
        model.setAddress(text.trimmingCharacters(in: .whitespacesAndNewlines)); close()
    }
}

struct WebView: NSViewRepresentable {
    let web: WKWebView
    func makeNSView(context: Context) -> WKWebView { web }
    func updateNSView(_ v: WKWebView, context: Context) {}
}
