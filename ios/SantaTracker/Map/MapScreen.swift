import SwiftUI
import WebKit

/// The web globe (`/map`) running in a web view. Replay, live, flight log and
/// weather are all the website's own code, so they update with every deploy.
struct MapScreen: View {
    let flight: String
    let mode: String
    let onClose: () -> Void

    @State private var state: MapWebView.LoadState = .loading
    @State private var reloadToken = 0

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            // Stays inside the safe area: the site's own env(safe-area-inset-*) padding
            // doesn't take effect in a web view, so the header would sit under the island
            MapWebView(url: mapURL, reloadToken: reloadToken, state: $state, onLeaveMap: onClose)
                .opacity(state == .loaded ? 1 : 0.01)

            switch state {
            case .loading:
                Text("Establishing satellite connections...")
                    .font(Terminal.font(13))
                    .foregroundStyle(Terminal.green)
                    .phosphorGlow()
                    .phaseAnimator([1.0, 0.4]) { view, opacity in view.opacity(opacity) } animation: { _ in .easeInOut(duration: 0.8) }
            case .failed:
                VStack(alignment: .leading, spacing: 16) {
                    Text("SATELLITE LINK FAILED.")
                    Text("Check your connection and try again.")
                    HStack(spacing: 12) {
                        Button { state = .loading; reloadToken += 1 } label: { CommandLabel(key: "R", label: "RETRY") }
                            .buttonStyle(CommandButtonStyle(kind: .primary))
                        Button(action: onClose) { CommandLabel(key: "B", label: "BACK") }
                            .buttonStyle(CommandButtonStyle())
                    }
                    .fixedSize()
                }
                .font(Terminal.font(14))
                .foregroundStyle(Terminal.green)
                .phosphorGlow()
                .padding(24)
            case .loaded:
                EmptyView()
            }
        }
    }

    private var mapURL: URL {
        var components = URLComponents(url: AppEnvironment.url("/map"), resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "flight", value: flight), URLQueryItem(name: "mode", value: mode)]
        return components.url!
    }
}

struct MapWebView: UIViewRepresentable {
    enum LoadState { case loading, loaded, failed }

    let url: URL
    let reloadToken: Int
    @Binding var state: LoadState
    let onLeaveMap: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.backgroundColor = .black
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = false
        webView.navigationDelegate = context.coordinator
        #if DEBUG
        webView.isInspectable = true
        #endif

        context.coordinator.observe(webView)
        webView.load(URLRequest(url: url))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        if context.coordinator.reloadToken != reloadToken {
            context.coordinator.reloadToken = reloadToken
            webView.load(URLRequest(url: url))
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        private let parent: MapWebView
        private var urlObservation: NSKeyValueObservation?
        private var didLeave = false
        var reloadToken: Int

        init(_ parent: MapWebView) {
            self.parent = parent
            self.reloadToken = parent.reloadToken
        }

        /// The map's "[ESC] BACK" link is a client-side Next.js navigation to "/",
        /// which never reaches the navigation delegate, so watch the URL instead.
        func observe(_ webView: WKWebView) {
            urlObservation = webView.observe(\.url, options: [.new]) { [weak self] webView, _ in
                guard let url = webView.url else { return }
                DispatchQueue.main.async { self?.checkForExit(url) }
            }
        }

        private func checkForExit(_ url: URL) {
            guard !didLeave, url.host == parent.url.host, url.path != "/map" else { return }
            didLeave = true
            parent.onLeaveMap()
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { return decisionHandler(.allow) }
            if url.host != parent.url.host, navigationAction.navigationType == .linkActivated {
                // Outside links open in Safari rather than inside the tracker
                UIApplication.shared.open(url)
                return decisionHandler(.cancel)
            }
            if url.host == parent.url.host, url.path != "/map", navigationAction.targetFrame?.isMainFrame == true {
                checkForExit(url)
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            parent.state = .loaded
            #if DEBUG
            // Lets the simulator check the back link returns to the native menu, e.g. -AutoMapBack YES
            if UserDefaults.standard.bool(forKey: "AutoMapBack") {
                DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                    webView.evaluateJavaScript("document.querySelector('a[href=\"/\"]').click()")
                }
            }
            #endif
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            parent.state = .failed
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            parent.state = .failed
        }
    }
}
