// 静默找图：用系统自带的网页引擎去 Pinterest 找图，不用另装浏览器。
// 找图时看不见、不进程序坞、不碰鼠标和键盘；只有登录、自己逛的时候才开一个窗口。登录只存在这台电脑上，密码由用户自己在 Pinterest 页面里填，这里不读。
// 从标准输入读一段 JSON：{"op":"search","words":[..],"seen":[..],"each":20}、{"op":"login"}、{"op":"look","word":".."}、{"op":"state"}、{"op":"forget"}
import AppKit
import WebKit

let ask = (try? JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile())) as? [String: Any] ?? [:]
let op = ask["op"] as? String ?? "", words = ask["words"] as? [String] ?? [], seen = Set(ask["seen"] as? [String] ?? []), each = ask["each"] as? Int ?? 20
let HOME = "https://www.pinterest.com/", app = NSApplication.shared
func done(_ value: [String: Any]) -> Never { FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: value)); exit(0) }
func search(_ word: String) -> URL { var c = URLComponents(string: HOME + "search/pins/")!; c.queryItems = [URLQueryItem(name: "q", value: word)]; return c.url! }
func ours(_ host: String) -> Bool { host.range(of: #"(^|\.)pinterest\.[a-z]{2,3}(\.[a-z]{2})?$"#, options: .regularExpression) != nil }
/// 找图和自己逛只上 Pinterest。登录是用户自己在操作，谷歌、LINE 登录要在好几个网址之间来回跳，都放行，标题栏会写明现在是哪个网站。
func allowed(_ url: URL?) -> Bool {
    guard let url, let host = url.host?.lowercased() else { return url?.scheme == "about" }
    return url.scheme == "https" && (op == "login" || ours(host))
}
let READ = #"""
const rows = [...document.querySelectorAll('a[href*="/pin/"] img[src*="i.pinimg.com"]')].map(im => {
  const card = im.closest('[data-test-id="pin"]') || im.closest('a');
  return { page: im.closest('a').href.split('?')[0], image: im.src, title: im.alt || '', ad: /Promoted|Sponsored|推广|广告/.test(card.innerText || '') };
});
window.scrollBy(0, innerHeight * 1.2);
return { rows, none: /couldn't find any Pins|没有找到/.test(document.body ? document.body.innerText : '') };
"""#
@MainActor func settings() -> WKWebViewConfiguration {
    let c = WKWebViewConfiguration(); c.websiteDataStore = .default(); c.mediaTypesRequiringUserActionForPlayback = .all
    if #available(macOS 14.0, *) { c.preferences.inactiveSchedulingPolicy = .none }
    return c
}
@MainActor func signed() async -> Bool { await WKWebsiteDataStore.default().httpCookieStore.allCookies().contains { $0.name == "_auth" && $0.value == "1" && ours($0.domain.trimmingCharacters(in: ["."])) } }

@MainActor final class Work: NSObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    var window: NSWindow!, views: [WKWebView] = [], failed: [String?] = [], pops: [NSWindow] = [], eyes: [NSKeyValueObservation] = []
    // ---- 静默找图 ----
    func find() async {
        guard await signed() else { done(["rows": [], "login": true, "error": ""]) }
        // 放在屏幕里、完全透明、垫在所有窗口最下面、鼠标穿透：放到屏幕外会被系统当成没人看而停住
        let box = NSView(frame: NSRect(x: 0, y: 0, width: 1280, height: 1600))
        window = NSWindow(contentRect: box.frame, styleMask: .borderless, backing: .buffered, defer: false); window.contentView = box
        window.alphaValue = 0; window.ignoresMouseEvents = true; window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        window.setFrameOrigin(NSScreen.main?.frame.origin ?? .zero)
        for word in words {
            let v = WKWebView(frame: box.bounds, configuration: settings()); v.navigationDelegate = self; box.addSubview(v); views.append(v); failed.append(nil)
            v.load(URLRequest(url: search(word), timeoutInterval: 30))
        }
        window.orderBack(nil)
        let begin = Date(); var got = words.map { _ in [[String: Any]]() }, keys = words.map { _ in Set<String>() }, idle = words.map { _ in 0 }, over = words.map { _ in false }
        while over.contains(false), Date().timeIntervalSince(begin) < 60 {
            try? await Task.sleep(nanoseconds: 700_000_000)
            for i in words.indices where !over[i] {
                if failed[i] != nil { over[i] = true; continue }
                guard let r = try? await views[i].callAsyncJavaScript(READ, contentWorld: .defaultClient) as? [String: Any] else { continue }
                let before = got[i].count
                for row in r["rows"] as? [[String: Any]] ?? [] {
                    guard row["ad"] as? Bool != true, let page = row["page"] as? String, let image = row["image"] as? String, let u = URL(string: page), let host = u.host, ours(host),
                          u.path.range(of: #"^/pin/\d+/?$"#, options: .regularExpression) != nil,
                          let key = URL(string: image)?.pathComponents.dropFirst(2).joined(separator: "/"), !seen.contains(key), keys[i].insert(key).inserted else { continue }
                    got[i].append(["page": page, "image": image, "title": (row["title"] as? String ?? "").replacingOccurrences(of: "其中包括图片：", with: ""), "key": key, "word": i])
                }
                idle[i] = got[i].count == before ? idle[i] + 1 : 0
                over[i] = got[i].count >= each || (got[i].isEmpty ? idle[i] >= (r["none"] as? Bool == true ? 5 : 30) : idle[i] >= 7)
            }
        }
        let empty = !got.contains { !$0.isEmpty }, out = empty ? !(await signed()) : false
        done(["rows": got.map { Array($0.prefix(each)) }, "login": out, "error": failed.compactMap { $0 }.first ?? "", "seconds": Date().timeIntervalSince(begin)])
    }
    // ---- 看得见的窗口：登录、自己逛 ----
    func show(_ url: URL, _ title: String, _ size: NSSize) {
        let v = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: settings()); v.navigationDelegate = self; v.uiDelegate = self; v.allowsBackForwardNavigationGestures = true; views = [v]
        window = frame(v, title, size); v.load(URLRequest(url: url, timeoutInterval: 30))
    }
    func frame(_ v: WKWebView, _ title: String, _ size: NSSize) -> NSWindow {
        let w = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        w.title = title; w.contentView = v; w.isReleasedWhenClosed = false; w.delegate = self; w.center()
        eyes.append(v.observe(\.url) { [weak w] v, _ in MainActor.assumeIsolated { w?.title = title + (v.url?.host.map { " · " + $0 } ?? "") } })
        if let main = window { main.addChildWindow(w, ordered: .above) }      // 弹出来的小窗口一直压在大窗口上面，不会被盖住找不到
        w.makeKeyAndOrderFront(nil); app.activate(ignoringOtherApps: true); return w
    }
    func watch() async {
        while true { if await signed() { try? await Task.sleep(nanoseconds: 1_500_000_000); done(["login": true]) }; try? await Task.sleep(nanoseconds: 700_000_000) }
    }
    func windowWillClose(_ n: Notification) {
        guard let w = n.object as? NSWindow else { return }
        if w === window { Task { done(["login": await signed()]) } } else { pops.removeAll { $0 === w } }
    }
    func webViewDidClose(_ v: WKWebView) { v.window?.close() }
    func webView(_ v: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        guard allowed(a.request.url) else { if let u = a.request.url, u.scheme == "https" { NSWorkspace.shared.open(u) }; return nil }
        let size = NSSize(width: 500, height: 680), new = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: c); new.navigationDelegate = self; new.uiDelegate = self
        pops.append(frame(new, "登录", size)); return new
    }
    func webView(_ v: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        if a.targetFrame?.isMainFrame == false || allowed(a.request.url) { return .allow }
        FileHandle.standardError.write(Data("拦下 \(a.request.url?.host ?? "")\n".utf8))
        if op != "search", a.navigationType == .linkActivated, let u = a.request.url, u.scheme == "https" { NSWorkspace.shared.open(u) }
        return .cancel
    }
    func webViewWebContentProcessDidTerminate(_ v: WKWebView) { v.reload() }
    func webView(_ v: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        guard (e as NSError).code != NSURLErrorCancelled, (e as NSError).code != 102 else { return }      // 自己拦下的、换了地址的，不算失败
        if op == "search" { if let i = views.firstIndex(of: v) { failed[i] = e.localizedDescription } } else { done(["login": false, "error": e.localizedDescription]) }
    }
}
@MainActor func menu() {       // 没有这一份，窗口里就不能用 ⌘C、⌘V、⌘W
    let bar = NSMenu(), edit = NSMenuItem(), sub = NSMenu(title: "编辑"); edit.submenu = sub; bar.addItem(edit)
    for (t, s, k) in [("撤销", "undo:", "z"), ("剪切", "cut:", "x"), ("拷贝", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a"), ("关闭", "performClose:", "w")] { sub.addItem(withTitle: t, action: Selector((s)), keyEquivalent: k) }
    app.mainMenu = bar
}
MainActor.assumeIsolated {
    let home = getppid(), tick = Timer(timeInterval: 2, repeats: true) { _ in if getppid() != home { exit(0) } }; RunLoop.main.add(tick, forMode: .common)      // 工作台退出了，这里也跟着退
    let work = Work(); app.setActivationPolicy(op == "login" || op == "look" ? .accessory : .prohibited)
    Task { @MainActor in
        switch op {
        case "search": await work.find()
        case "login": menu(); work.show(URL(string: HOME + "login/")!, "登录 Pinterest", NSSize(width: 520, height: 760)); await work.watch()
        case "look": menu(); work.show(search(ask["word"] as? String ?? ""), "Pinterest", NSSize(width: 1080, height: 780))
        case "state": done(["login": await signed()])
        case "forget":
            let s = WKWebsiteDataStore.default(); await s.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast); done(["login": await signed()])
        default: done(["error": "没有这个操作"])
        }
    }
    withExtendedLifetime(work) { app.run() }
}
