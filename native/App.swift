import AppKit
import WebKit
import UniformTypeIdentifiers
// 同一份外壳做出两个 App：完整的「子牧AIGC工作台」，和只有资产的「子牧资产工作台」
let brand = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? "子牧AIGC工作台"
let solo = Bundle.main.bundleIdentifier == "local.zimu.assetstudio"

/// The page draws the toolbar itself. Empty parts of its top band move the window,
/// exactly like a native toolbar; buttons and fields reported by the page stay clickable.
final class ChromeWebView: WKWebView {
    var dragBand: CGFloat = 0
    var noDragRects: [CGRect] = []

    override func mouseDown(with event: NSEvent) {
        if startsWindowDrag(event) {
            if event.clickCount == 2 { performTitlebarDoubleClick() }
            else { window?.performDrag(with: event) }
            return
        }
        super.mouseDown(with: event)
    }

    private func startsWindowDrag(_ event: NSEvent) -> Bool {
        guard dragBand > 0, magnification == 1, pageZoom > 0 else { return false }
        let point = convert(event.locationInWindow, from: nil)
        let x = point.x / pageZoom
        let y = (isFlipped ? point.y : bounds.height - point.y) / pageZoom
        guard y >= 0, y <= dragBand else { return false }
        return !noDragRects.contains { $0.insetBy(dx: -2, dy: -2).contains(CGPoint(x: x, y: y)) }
    }

    private func performTitlebarDoubleClick() {
        switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
        case "None": break
        case "Minimize": window?.performMiniaturize(nil)
        default: window?.performZoom(nil)
        }
    }
}

/// Status messages float under the toolbar and never take clicks.
final class PassthroughView: NSView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

final class WorkbenchController: NSObject, NSApplicationDelegate, NSWindowDelegate,
    WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandlerWithReply, WKScriptMessageHandler {
    private var window: NSWindow!
    var activity: NSObjectProtocol?
    private var webView: ChromeWebView!
    private var backdrop: NSVisualEffectView!
    private var cover: NSView!
    private var statusLabel: NSTextField!
    private var spinner: NSProgressIndicator!
    private var retryButton: NSButton!
    private var downloadLabel: NSTextField!
    private var noticeView: NSView!
    private var launcher: Process?
    private var serverURL: URL?
    private var ready = false
    private var terminating = false
    private var downloadNotice = 0
    private var filePanelOpen = false
    private var localDownloadCount = 0
    private var framePendingSelection: [URL] = []
    private var frameSourcePaths: Set<String> = []

    private struct Export {
        let download: WKDownload
        var temporary: URL?
        var destination: URL?
    }
    private var exports: [ObjectIdentifier: Export] = [:]

    func applicationDidFinishLaunching(_ notification: Notification) {
        makeMenus()
        makeWindow()
        connect()
    }

    private func makeMenus() {
        let bar = NSMenu()
        NSApp.mainMenu = bar
        func section(_ title: String) -> NSMenu {
            let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            let menu = NSMenu(title: title)
            item.submenu = menu
            bar.addItem(item)
            return menu
        }
        func command(_ menu: NSMenu, _ title: String, _ selector: Selector,
                     _ key: String = "", _ modifiers: NSEvent.ModifierFlags = [.command],
                     owned: Bool = true) {
            let item = NSMenuItem(title: title, action: selector, keyEquivalent: key)
            item.keyEquivalentModifierMask = modifiers
            if owned { item.target = self }
            menu.addItem(item)
        }
        let app = section(brand)
        command(app, "关于" + brand, #selector(about))
        app.addItem(.separator())
        command(app, "全局设置…", #selector(openSettings), ",")
        command(app, "选择 AI 和模型…", #selector(chooseAI))
        app.addItem(.separator())
        command(app, "隐藏" + brand, #selector(NSApplication.hide(_:)), "h", owned: false)
        command(app, "隐藏其他", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option], owned: false)
        command(app, "显示全部", #selector(NSApplication.unhideAllApplications(_:)), owned: false)
        app.addItem(.separator())
        command(app, "退出" + brand, #selector(NSApplication.terminate(_:)), "q", owned: false)

        let file = section("文件")
        command(file, "显示工作台", #selector(showWindow), "n")
        command(file, "打开下载文件夹", #selector(openDownloads), "j")
        command(file, "打开项目文件夹", #selector(openResults))
        file.addItem(.separator())
        command(file, "关闭窗口", #selector(NSWindow.performClose(_:)), "w", owned: false)

        let edit = section("编辑")
        command(edit, "撤销", Selector(("undo:")), "z", owned: false)
        command(edit, "重做", Selector(("redo:")), "z", [.command, .shift], owned: false)
        edit.addItem(.separator())
        for (title, action, key) in [("剪切", "cut:", "x"), ("复制", "copy:", "c"),
                                     ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            command(edit, title, Selector(action), key, owned: false)
        }


        let view = section("显示")
        for (index, name) in (solo ? ["人物", "场景", "道具", "音色", "调色"] : ["剧本", "资产", "调色", "提示词", "视频", "剪辑"]).enumerated() {
            let item = NSMenuItem(title: name, action: #selector(showStage(_:)), keyEquivalent: "\(index + 1)")
            item.target = self
            item.tag = index
            view.addItem(item)
        }
        view.addItem(.separator())
        command(view, "切换浅色或深色", #selector(toggleTheme))
        view.addItem(.separator())
        command(view, "放大", #selector(zoomIn), "=")
        command(view, "缩小", #selector(zoomOut), "-")
        command(view, "实际大小", #selector(resetZoom), "0")
        view.addItem(.separator())
        command(view, "刷新界面…", #selector(refresh), "r")
        command(view, "重新连接后台…", #selector(reconnect))
        command(view, "在浏览器中打开", #selector(openBrowser))
        view.addItem(.separator())
        command(view, "进入或退出全屏", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control], owned: false)

        let windows = section("窗口")
        NSApp.windowsMenu = windows
        command(windows, "最小化", #selector(NSWindow.performMiniaturize(_:)), "m", owned: false)
        command(windows, "显示工作台", #selector(showWindow))
    }

    private func makeWindow() {
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1600, height: 1000)
        let size = NSSize(width: min(1480, screen.width * 0.92), height: min(940, screen.height * 0.88))
        // The page runs edge to edge: its sidebar reaches the top and holds the window buttons.
        window = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.title = brand
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.titlebarSeparatorStyle = .none
        // An empty unified toolbar gives the 52 pt title band, so the window buttons sit
        // centered in it exactly as in Finder or Notes. The page draws the actual controls.
        let toolbar = NSToolbar(identifier: "WorkbenchToolbar")
        toolbar.showsBaselineSeparator = false
        window.toolbar = toolbar
        window.toolbarStyle = .unified
        window.minSize = NSSize(width: 860, height: 600)
        window.isReleasedWhenClosed = false
        window.delegate = self
        applyTheme(UserDefaults.standard.string(forKey: "WorkbenchTheme") ?? "auto", persist: false)
        window.collectionBehavior = [.fullScreenPrimary]
        window.center()
        window.setFrameAutosaveName("ZimuAIGCWindow")
        let content = window.contentView!

        // Real sidebar material behind the transparent page. Opaque page areas cover it;
        // only the sidebar lets the desktop tint come through.
        backdrop = NSVisualEffectView()
        backdrop.material = .sidebar
        backdrop.blendingMode = .behindWindow
        backdrop.state = .followsWindowActiveState
        backdrop.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(backdrop)
        pin(backdrop, to: content)

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.mediaTypesRequiringUserActionForPlayback = []      // 剪辑页的预览要自己接着放下一段
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "workbenchFiles")
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "zimuFiles")
        configuration.userContentController.add(self, contentWorld: .page, name: "zimuWindow")
        // 关掉窗口后，自动做图还要接着往下走。
        if #available(macOS 14.0, *) { configuration.preferences.inactiveSchedulingPolicy = .none }
        activity = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "自动出图")
        webView = ChromeWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        // 切到别的软件、窗口被挡住时也照常刷新：出图、写稿的结果随到随收。
        let keepAwake = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
        if webView.responds(to: keepAwake) { webView.perform(keepAwake, with: nil) }
        webView.uiDelegate = self
        webView.allowsMagnification = true
        webView.setValue(false, forKey: "drawsBackground")
        webView.underPageBackgroundColor = .clear
        let storedZoom = UserDefaults.standard.double(forKey: "PageZoom")
        webView.pageZoom = storedZoom > 0 ? min(2, max(0.5, storedZoom)) : 1
        webView.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(webView)
        pin(webView, to: content)

        // Loading and failure screen.
        cover = NSView()
        cover.translatesAutoresizingMaskIntoConstraints = false
        cover.wantsLayer = true
        cover.layer?.backgroundColor = window.backgroundColor.cgColor
        content.addSubview(cover)
        pin(cover, to: content)
        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        let logo = NSImageView()
        logo.imageScaling = .scaleProportionallyUpOrDown
        logo.wantsLayer = true
        logo.layer?.cornerRadius = 18
        logo.layer?.cornerCurve = .continuous
        logo.layer?.masksToBounds = true
        if let logoURL = Bundle.main.url(forResource: "zimu-logo", withExtension: "png") {
            logo.image = NSImage(contentsOf: logoURL)
        }
        logo.widthAnchor.constraint(equalToConstant: 72).isActive = true
        logo.heightAnchor.constraint(equalToConstant: 72).isActive = true
        let title = NSTextField(labelWithString: brand)
        title.font = .systemFont(ofSize: 22, weight: .heavy)
        title.textColor = .labelColor
        statusLabel = NSTextField(wrappingLabelWithString: "")
        statusLabel.alignment = .center
        statusLabel.font = .systemFont(ofSize: 13)
        statusLabel.textColor = .secondaryLabelColor
        statusLabel.widthAnchor.constraint(lessThanOrEqualToConstant: 460).isActive = true
        statusLabel.isHidden = true
        spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isHidden = true
        retryButton = NSButton(title: "重新打开", target: self, action: #selector(retry))
        if #available(macOS 26.0, *) { retryButton.bezelStyle = .glass } else { retryButton.bezelStyle = .rounded }
        retryButton.controlSize = .large
        for item in [logo, title, spinner, statusLabel, retryButton] as [NSView] { stack.addArrangedSubview(item) }
        stack.setCustomSpacing(10, after: logo)
        stack.setCustomSpacing(20, after: title)
        cover.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: cover.centerYAnchor, constant: -20)
        ])

        // Download and save notices: a floating capsule under the toolbar, top right.
        downloadLabel = NSTextField(labelWithString: "")
        downloadLabel.translatesAutoresizingMaskIntoConstraints = false
        downloadLabel.font = .systemFont(ofSize: 12.5, weight: .medium)
        downloadLabel.textColor = .labelColor
        downloadLabel.lineBreakMode = .byTruncatingMiddle
        downloadLabel.maximumNumberOfLines = 1
        let capsule: NSView
        if #available(macOS 26.0, *) {
            let glass = NSGlassEffectView()
            glass.cornerRadius = 17
            capsule = glass
        } else {
            let effect = NSVisualEffectView()
            effect.material = .popover
            effect.blendingMode = .withinWindow
            effect.state = .active
            effect.wantsLayer = true
            effect.layer?.cornerRadius = 17
            effect.layer?.masksToBounds = true
            capsule = effect
        }
        let labelHolder = PassthroughView()
        labelHolder.translatesAutoresizingMaskIntoConstraints = false
        labelHolder.addSubview(downloadLabel)
        NSLayoutConstraint.activate([
            downloadLabel.leadingAnchor.constraint(equalTo: labelHolder.leadingAnchor, constant: 16),
            downloadLabel.trailingAnchor.constraint(equalTo: labelHolder.trailingAnchor, constant: -16),
            downloadLabel.centerYAnchor.constraint(equalTo: labelHolder.centerYAnchor),
            labelHolder.heightAnchor.constraint(equalToConstant: 34)
        ])
        if #available(macOS 26.0, *), let glass = capsule as? NSGlassEffectView {
            glass.contentView = labelHolder
        } else {
            capsule.addSubview(labelHolder)
            pin(labelHolder, to: capsule)
        }
        let holder = PassthroughView()
        holder.translatesAutoresizingMaskIntoConstraints = false
        capsule.translatesAutoresizingMaskIntoConstraints = false
        holder.addSubview(capsule)
        pin(capsule, to: holder)
        holder.isHidden = true
        holder.wantsLayer = true
        holder.shadow = {
            let shadow = NSShadow()
            shadow.shadowColor = NSColor.black.withAlphaComponent(0.18)
            shadow.shadowBlurRadius = 18
            shadow.shadowOffset = NSSize(width: 0, height: -6)
            return shadow
        }()
        content.addSubview(holder)
        NSLayoutConstraint.activate([
            holder.topAnchor.constraint(equalTo: content.topAnchor, constant: 62),
            holder.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -16),
            holder.widthAnchor.constraint(lessThanOrEqualToConstant: 460)
        ])
        noticeView = holder
        showWindow()
    }

    private func pin(_ view: NSView, to container: NSView) {
        NSLayoutConstraint.activate([
            view.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            view.topAnchor.constraint(equalTo: container.topAnchor),
            view.bottomAnchor.constraint(equalTo: container.bottomAnchor)
        ])
    }

    private func syncChrome() {
        runPage("window.zimuShell&&zimuShell.full(\(window.styleMask.contains(.fullScreen)))")
    }

    private func runPage(_ script: String) {
        guard ready else { return }
        webView.evaluateJavaScript(script)
    }

    /// auto 跟随系统：窗口不再指定深浅，网页里的深浅色查询也就跟着系统走。
    private func applyTheme(_ theme: String, persist: Bool = true) {
        if persist { UserDefaults.standard.set(theme, forKey: "WorkbenchTheme") }
        window.appearance = theme == "auto" ? nil : NSAppearance(named: theme == "dark" ? .darkAqua : .aqua)
        let dark = theme == "auto" ? NSApp.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua : theme == "dark"
        // Matches the page canvas: #f5f5f7 in light, a tinted #111114 in dark.
        let background = dark ? NSColor(srgbRed: 17 / 255, green: 17 / 255, blue: 20 / 255, alpha: 1)
                              : NSColor(srgbRed: 245 / 255, green: 245 / 255, blue: 247 / 255, alpha: 1)
        window.backgroundColor = background
        cover?.layer?.backgroundColor = background.cgColor
    }

    private func connect() {
        if let old = launcher { launcher = nil; if old.isRunning { old.terminate() } }
        ready = false
        cover.isHidden = false
        retryButton.isHidden = true
        statusLabel.isHidden = true
        spinner.isHidden = false
        spinner.startAnimation(nil)
        let program = Bundle.main.resourceURL!.appendingPathComponent("程序")
        let process = Process()
        let output = Pipe()
        // 用自带的 Python；万一缺了，再借系统的
        let bundled = program.appendingPathComponent("runtime/bin/python3").path
        process.executableURL = URL(fileURLWithPath: FileManager.default.isExecutableFile(atPath: bundled) ? bundled : "/usr/bin/python3")
        process.arguments = [program.appendingPathComponent("server.py").path, "--parent", "\(ProcessInfo.processInfo.processIdentifier)"]
        process.currentDirectoryURL = program
        var environment = ProcessInfo.processInfo.environment
        environment["PYTHONDONTWRITEBYTECODE"] = "1"
        process.environment = environment
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        var received = Data()
        var reused = false
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let chunk = handle.availableData
            if chunk.isEmpty { handle.readabilityHandler = nil; return }
            received.append(chunk)
            guard received.contains(10), let info = try? JSONSerialization.jsonObject(with: received) as? [String: Any] else { return }
            handle.readabilityHandler = nil
            reused = info["reused"] as? Bool ?? false
            DispatchQueue.main.async {
                guard let self = self, self.launcher === process || reused else { return }
                guard let raw = info["url"] as? String, let url = URL(string: raw), self.isWorkbench(url) else {
                    self.fail("本机后台没有准备好，请点「重新打开」。")
                    return
                }
                self.serverURL = url
                self.webView.load(URLRequest(url: url))
            }
        }
        process.terminationHandler = { [weak self] task in
            DispatchQueue.main.async {
                guard let self = self, self.launcher === task else { return }
                self.launcher = nil
                guard !self.terminating, !reused else { return }
                self.fail("本机后台停了。已提交的出图不受影响，点「重新打开」继续。")
            }
        }
        launcher = process
        do { try process.run() }
        catch { launcher = nil; fail("无法启动本机后台：\(error.localizedDescription)") }
    }

    private func fail(_ message: String) {
        ready = false
        cover.isHidden = false
        spinner.stopAnimation(nil)
        spinner.isHidden = true
        retryButton.isHidden = false
        statusLabel.isHidden = false
        statusLabel.stringValue = message
    }

    /// Shell and video pages use two ports on this Mac; nothing else is ever framed.
    private func isWorkbench(_ url: URL?) -> Bool {
        guard let url = url else { return false }
        return url.scheme == "http" && url.host == "127.0.0.1" && url.port != nil && url.user == nil && url.password == nil
    }

    private func isShell(_ url: URL?) -> Bool { isWorkbench(url) && url?.port == serverURL?.port }

    private func isFramePage(_ frame: WKFrameInfo) -> Bool {
        return isWorkbench(frame.request.url) && frame.request.url?.path == "/frames/index.html"
    }

    private func resolveFrameSourcePaths(_ entries: [[String: Any]]) -> [String] {
        let selections = framePendingSelection
        framePendingSelection.removeAll()
        var resolved: [String] = []
        var usedFiles: Set<Int> = []
        for entry in entries {
            let name = (entry["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let relative = (entry["relative"] as? String ?? name).replacingOccurrences(of: "\\", with: "/")
            let parts = relative.split(separator: "/").map(String.init)
            guard !name.isEmpty, !parts.isEmpty, !parts.contains("..") else { resolved.append(""); continue }
            var match: URL?
            for (index, selection) in selections.enumerated() {
                var isDirectory: ObjCBool = false
                guard FileManager.default.fileExists(atPath: selection.path, isDirectory: &isDirectory) else { continue }
                if isDirectory.boolValue {
                    let candidate: URL
                    if parts.first == selection.lastPathComponent {
                        candidate = selection.deletingLastPathComponent().appendingPathComponent(relative)
                    } else {
                        candidate = selection.appendingPathComponent(relative)
                    }
                    if FileManager.default.fileExists(atPath: candidate.path) { match = candidate.standardizedFileURL; break }
                } else if !usedFiles.contains(index), selection.lastPathComponent == name {
                    usedFiles.insert(index); match = selection.standardizedFileURL; break
                }
            }
            if let match = match,
               (try? match.resourceValues(forKeys: [.isRegularFileKey, .contentTypeKey]).isRegularFile) == true,
               (try? match.resourceValues(forKeys: [.contentTypeKey]).contentType?.conforms(to: .image)) == true {
                frameSourcePaths.insert(match.path)
                resolved.append(match.path)
            } else {
                resolved.append("")
            }
        }
        return resolved
    }

    private func isLocalBlob(_ url: URL?) -> Bool {
        guard let url = url, url.scheme == "blob" else { return false }
        return isWorkbench(URL(string: String(url.absoluteString.dropFirst(5))))
    }

    private func saveDraft(_ completion: @escaping () -> Void) {
        guard ready else { completion(); return }
        webView.callAsyncJavaScript("await window.zimuShell?.flush()", in: nil, in: .page) { _ in completion() }
    }

    @objc private func retry() { connect() }
    @objc private func showWindow() {
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
    @objc private func refresh() {
        guard ready else { connect(); return }
        let alert = NSAlert()
        alert.messageText = "刷新工作台界面？"
        alert.informativeText = "内容会先保存。正在出的图继续做，做好自动收回。"
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "刷新")
        alert.beginSheetModal(for: window) { response in
            if response == .alertSecondButtonReturn { self.saveDraft { self.webView.reload() } }
        }
    }
    @objc private func reconnect() {
        guard ready else { connect(); return }
        let alert = NSAlert()
        alert.messageText = "重新连接并打开工作台？"
        alert.informativeText = "内容会先保存，再重启本机后台。正在出的图继续做，做好自动收回。"
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "重新连接")
        alert.beginSheetModal(for: window) { response in
            if response == .alertSecondButtonReturn { self.saveDraft { self.connect() } }
        }
    }
    private func setZoom(_ value: Double) {
        webView.pageZoom = min(2, max(0.5, value))
        UserDefaults.standard.set(webView.pageZoom, forKey: "PageZoom")
        syncChrome()
    }
    @objc private func chooseAI() { showWindow(); runPage("window.zimuShell&&zimuShell.ai()") }
    @objc private func showStage(_ sender: NSMenuItem) { runPage("window.zimuShell&&zimuShell.go(\(sender.tag))") }
    @objc private func toggleTheme() { runPage("zimuShell.flip()") }
    @objc private func openSettings() { showWindow(); runPage("zimuShell.settings()") }
    @objc private func zoomIn() { setZoom(webView.pageZoom + 0.1) }
    @objc private func zoomOut() { setZoom(webView.pageZoom - 0.1) }
    @objc private func resetZoom() { setZoom(1) }
    @objc private func openBrowser() { if let url = serverURL { NSWorkspace.shared.open(url) } }
    @objc private func openDownloads() {
        if let url = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first {
            NSWorkspace.shared.open(url)
        }
    }
    @objc private func openResults() { runPage("openFolder().catch(fail)") }
    private func showMediaMenu(_ target: [String: String], frame: WKFrameInfo, at point: NSPoint) {
        let menu = NSMenu(title: "素材操作")
        menu.autoenablesItems = false
        for (title, operation, symbol) in [("在访达中显示", "reveal", "folder"),
                                           ("下载素材", "download", "arrow.down.to.line"),
                                           ("复制素材", "copy", "doc.on.doc")] {
            let item = NSMenuItem(title: title, action: #selector(performMediaAction(_:)), keyEquivalent: "")
            item.target = self
            item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: title)
            item.representedObject = ["target": target, "operation": operation, "frame": frame] as [String: Any]
            item.isEnabled = operation != "reveal" || target["path"] != nil || target["url"] != nil
            menu.addItem(item)
        }
        menu.popUp(positioning: nil, at: point, in: nil)
    }

    @objc private func performMediaAction(_ sender: NSMenuItem) {
        guard let context = sender.representedObject as? [String: Any],
              let target = context["target"] as? [String: String],
              let operation = context["operation"] as? String else { return }
        // The selected menu item owns its target; a later right-click cannot change this operation.
        if let token = target["previewToken"], operation == "copy" || operation == "download",
           let frame = context["frame"] as? WKFrameInfo {
            webView.callAsyncJavaScript("return await window.WorkbenchMediaMenu.perform(token, operation)",
                                       arguments: ["token": token, "operation": operation],
                                       in: frame, in: .page) { result in
                if case .failure = result { self.notice("素材页面已变化，请重新右键选择。") }
            }
            return
        }
        if let path = target["path"], frameSourcePaths.contains(path) {
            useLocalMedia(URL(fileURLWithPath: path), operation: operation)
            return
        }
        guard let raw = target["url"], let mediaURL = URL(string: raw), isWorkbench(mediaURL),
              var endpoint = URLComponents(url: mediaURL, resolvingAgainstBaseURL: false) else {
            notice("没有找到当前素材。")
            return
        }
        endpoint.fragment = nil
        endpoint.path = "/api/media/info"
        endpoint.queryItems = [URLQueryItem(name: "url", value: mediaURL.absoluteString)]
        guard let url = endpoint.url else { return }
        URLSession.shared.dataTask(with: url) { data, response, error in
            DispatchQueue.main.async {
                let info = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
                guard error == nil, (response as? HTTPURLResponse)?.statusCode == 200,
                      let path = info?["path"] as? String, path.hasPrefix("/") else {
                    self.notice(info?["error"] as? String ?? "本地素材读取失败，请重新打开工作台后再试。")
                    return
                }
                self.useLocalMedia(URL(fileURLWithPath: path), operation: operation)
            }
        }.resume()
    }

    private func useLocalMedia(_ source: URL, operation: String) {
        guard FileManager.default.fileExists(atPath: source.path) else {
            notice("素材文件已经移动或不存在。")
            return
        }
        if operation == "reveal" {
            NSWorkspace.shared.activateFileViewerSelecting([source])
        } else if operation == "copy" {
            let item = NSPasteboardItem()
            item.setString(source.absoluteString, forType: .fileURL)
            // One clipboard item holds the image and its file representation. Videos use the file.
            if UTType(filenameExtension: source.pathExtension)?.conforms(to: .image) == true,
               let image = NSImage(contentsOf: source), let tiff = image.tiffRepresentation {
                item.setData(tiff, forType: .tiff)
                if let bitmap = NSBitmapImageRep(data: tiff), let png = bitmap.representation(using: .png, properties: [:]) {
                    item.setData(png, forType: .png)
                }
            }
            let pasteboard = NSPasteboard.general
            pasteboard.clearContents()
            notice(pasteboard.writeObjects([item]) ? "素材已复制到剪贴板。" : "素材复制失败，请重试。")
        } else if operation == "download" {
            guard !filePanelOpen else {
                notice("请先关闭当前文件选择窗口。")
                return
            }
            let panel = NSSavePanel()
            panel.title = "下载素材"
            panel.prompt = "保存"
            panel.canCreateDirectories = true
            panel.isExtensionHidden = false
            panel.nameFieldStringValue = source.lastPathComponent
            if let type = UTType(filenameExtension: source.pathExtension) {
                panel.allowedContentTypes = [type]
                panel.allowsOtherFileTypes = false
            }
            panel.directoryURL = UserDefaults.standard.url(forKey: "MediaDownloadDirectory")
                ?? FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
            filePanelOpen = true
            panel.beginSheetModal(for: window) { response in
                self.filePanelOpen = false
                guard response == .OK, let destination = panel.url else { return }
                UserDefaults.standard.set(destination.deletingLastPathComponent(), forKey: "MediaDownloadDirectory")
                guard source.resolvingSymlinksInPath().standardizedFileURL != destination.resolvingSymlinksInPath().standardizedFileURL else {
                    self.notice("素材已在这个位置，无需重复保存。")
                    return
                }
                self.saveLocalMedia(source, to: destination)
            }
        }
    }

    private func saveLocalMedia(_ source: URL, to destination: URL) {
        let temporary = destination.deletingLastPathComponent().appendingPathComponent(".zimu-\(UUID().uuidString).download")
        localDownloadCount += 1
        notice("正在保存素材：\(destination.lastPathComponent)", persistent: true)
        DispatchQueue.global(qos: .userInitiated).async {
            var copied = false
            do {
                try FileManager.default.copyItem(at: source, to: temporary)
                copied = true
                // The save panel handles replacement confirmation; commit only the completed copy.
                if FileManager.default.fileExists(atPath: destination.path) {
                    _ = try FileManager.default.replaceItemAt(destination, withItemAt: temporary)
                } else {
                    try FileManager.default.moveItem(at: temporary, to: destination)
                }
                DispatchQueue.main.async {
                    self.localDownloadCount -= 1
                    self.notice("已保存到：\(destination.path)")
                }
            } catch {
                let completedCopy = copied
                let message = error.localizedDescription
                if !copied { try? FileManager.default.removeItem(at: temporary) }
                DispatchQueue.main.async {
                    self.localDownloadCount -= 1
                    if completedCopy {
                        self.notice("保存未完成，临时文件保留在：\(temporary.path)", persistent: true)
                    } else {
                        self.notice("素材保存失败：\(message)")
                    }
                }
            }
        }
    }
    @objc private func about() {
        NSApp.orderFrontStandardAboutPanel(options: [
            .applicationName: brand,
            .applicationVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
            .credits: NSAttributedString(string: "从剧本到视频片段，一个窗口做完。\n项目和素材都保存在这台 Mac 上。")
        ])
    }

    func windowDidBecomeKey(_ notification: Notification) { syncChrome() }
    func windowDidResignKey(_ notification: Notification) { syncChrome() }
    func windowDidEnterFullScreen(_ notification: Notification) { syncChrome() }
    func windowDidExitFullScreen(_ notification: Notification) { syncChrome() }

    /// Toolbar regions reported by the page; see ChromeWebView.
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "zimuWindow", message.frameInfo.isMainFrame, isShell(message.frameInfo.request.url),
              let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        if type == "theme" { applyTheme(body["auto"] as? Bool == true ? "auto" : body["dark"] as? Bool == true ? "dark" : "light"); return }
        if type == "quit" { NSApp.terminate(nil); return }
        guard type == "regions" else { return }
        let band = (body["band"] as? NSNumber)?.doubleValue ?? 0
        let rects = (body["noDrag"] as? [[NSNumber]] ?? []).compactMap { values -> CGRect? in
            guard values.count == 4 else { return nil }
            return CGRect(x: values[0].doubleValue, y: values[1].doubleValue,
                          width: values[2].doubleValue, height: values[3].doubleValue)
        }
        webView.dragBand = max(0, min(band, 120))
        webView.noDragRects = rects
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        // Keep the page, frame imports and downloads alive when the red button closes the window.
        saveDraft {}
        sender.orderOut(nil)
        return false
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showWindow()
        return true
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if terminating { return .terminateNow }
        if !exports.isEmpty || localDownloadCount > 0 {
            showWindow()
            let alert = NSAlert()
            alert.messageText = "还有文件正在下载"
            alert.informativeText = "退出会中断这些下载。"
            alert.addButton(withTitle: "继续等待")
            alert.addButton(withTitle: "退出")
            guard alert.runModal() == .alertSecondButtonReturn else { return .terminateCancel }
        }
        terminating = true
        DispatchQueue.main.async {
            var replied = false
            let finish = {
                guard !replied else { return }
                replied = true
                NSApp.reply(toApplicationShouldTerminate: true)
            }
            self.saveDraft(finish)
            // A stopped WebKit process must not leave the app stuck during quit.
            DispatchQueue.main.asyncAfter(deadline: .now() + 3, execute: finish)
        }
        return .terminateLater
    }
    func applicationWillTerminate(_ notification: Notification) {
        if let process = launcher, process.isRunning { process.terminate() }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard isShell(webView.url) else { return }
        ready = true
        spinner.stopAnimation(nil)
        syncChrome()
        // Fade the loading screen out instead of cutting to the page.
        NSAnimationContext.runAnimationGroup({ context in
            context.duration = 0.28
            cover.animator().alphaValue = 0
        }, completionHandler: {
            if self.ready { self.cover.isHidden = true }
            self.cover.alphaValue = 1
        })
        window.makeFirstResponder(webView)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { fail("界面未能打开：\(error.localizedDescription)") }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { fail("界面载入中断：\(error.localizedDescription)") }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        fail("界面停了，内容都已保存。点「重新打开」恢复。")
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        let main = action.targetFrame?.isMainFrame ?? true
        if (main ? isShell(url) || (isWorkbench(url) && action.shouldPerformDownload) : isWorkbench(url)) || isLocalBlob(url) {
            decisionHandler(action.shouldPerformDownload ? .download : .allow)
        } else if url?.absoluteString == "about:blank" {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated, let url = url,
               ["https", "http"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let attachment = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().contains("attachment") ?? false
        decisionHandler(attachment || !response.canShowMIMEType ? .download : .allow)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // 素材右键菜单由工作台接管，禁止把当前工作台替换成孤立的图片页面。
        return nil
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        if message.name == "zimuFiles" { pickFiles(message, replyHandler); return }
        guard isWorkbench(message.frameInfo.request.url),
              let body = message.body as? [String: Any], let action = body["action"] as? String else {
            replyHandler(nil, "本机操作请求无效。")
            return
        }
        let mainActions = ["inputFiles", "inputMedia", "inputFolder", "outputFolder", "saveImage", "copyImage", "mediaMenu", "renderedImage", "getTheme", "setTheme"]
        let frameActions = ["frameSourcePaths", "frameOutputFolder", "frameSaveImage", "mediaMenu", "renderedImage"]
        let allowed = message.frameInfo.request.url?.path == "/" && !isShell(message.frameInfo.request.url) ? mainActions.contains(action)
            : isFramePage(message.frameInfo) && frameActions.contains(action)
        guard allowed else { replyHandler(nil, "这个页面不能执行该本机操作。"); return }
        if action == "getTheme" {
            replyHandler(["theme": window.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? "dark" : "light"] as NSDictionary, nil)
            return
        }
        if action == "setTheme" {
            guard let theme = body["theme"] as? String, ["light", "dark"].contains(theme) else {
                replyHandler(nil, "界面模式无效。")
                return
            }
            replyHandler(["theme": theme] as NSDictionary, nil)
            return
        }
        if action == "mediaMenu" {
            var target: [String: String] = [:]
            if let raw = body["url"] as? String, let url = URL(string: raw), isWorkbench(url),
               ["/media", "/cutouts/media", "/template", "/motion-template"].contains(url.path) {
                target["url"] = url.absoluteString
            } else if isFramePage(message.frameInfo), let path = body["path"] as? String,
                      frameSourcePaths.contains(path), FileManager.default.fileExists(atPath: path) {
                target["path"] = path
            }
            if let token = body["previewToken"] as? String, UUID(uuidString: token) != nil {
                target["previewToken"] = token
            }
            guard !target.isEmpty else { replyHandler(nil, "没有找到这张素材对应的本地文件。"); return }
            let point = NSEvent.mouseLocation
            replyHandler(["ok": true] as NSDictionary, nil)
            DispatchQueue.main.async { self.showMediaMenu(target, frame: message.frameInfo, at: point) }
            return
        }
        if action == "renderedImage" {
            guard let operation = body["operation"] as? String, ["copy", "download"].contains(operation),
                  let encoded = body["data"] as? String, encoded.utf8.count <= 160 * 1024 * 1024,
                  let data = Data(base64Encoded: encoded), !data.isEmpty, data.count <= 120 * 1024 * 1024,
                  data.starts(with: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
                  let bitmap = NSBitmapImageRep(data: data), bitmap.pixelsWide > 0, bitmap.pixelsHigh > 0 else {
                replyHandler(nil, "图片读取失败或尺寸过大，请降低图片尺寸后重试。")
                return
            }
            if operation == "copy" {
                // Copy rendered pixels directly; no source path, download or browser clipboard permission is needed.
                let item = NSPasteboardItem()
                item.setData(data, forType: .png)
                if let tiff = bitmap.representation(using: .tiff, properties: [:]) {
                    item.setData(tiff, forType: .tiff)
                }
                let pasteboard = NSPasteboard.general
                pasteboard.clearContents()
                if pasteboard.writeObjects([item]) { replyHandler(["ok": true] as NSDictionary, nil) }
                else { replyHandler(nil, "图片复制失败，请重试。") }
                return
            }
            guard !filePanelOpen else { replyHandler(nil, "请先关闭当前文件选择窗口。"); return }
            let rawName = body["name"] as? String ?? "素材.png"
            let basename = URL(fileURLWithPath: rawName).deletingPathExtension().lastPathComponent
            let panel = NSSavePanel()
            panel.title = "下载素材"
            panel.prompt = "保存"
            panel.canCreateDirectories = true
            panel.isExtensionHidden = false
            panel.nameFieldStringValue = (basename.isEmpty ? "素材" : basename) + ".png"
            panel.allowedContentTypes = [.png]
            panel.allowsOtherFileTypes = false
            panel.directoryURL = UserDefaults.standard.url(forKey: "MediaDownloadDirectory")
                ?? FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
            filePanelOpen = true
            panel.beginSheetModal(for: window) { response in
                self.filePanelOpen = false
                guard response == .OK, let destination = panel.url else {
                    replyHandler(["cancelled": true] as NSDictionary, nil)
                    return
                }
                UserDefaults.standard.set(destination.deletingLastPathComponent(), forKey: "MediaDownloadDirectory")
                self.localDownloadCount += 1
                DispatchQueue.global(qos: .userInitiated).async {
                    do {
                        try data.write(to: destination, options: .atomic)
                        DispatchQueue.main.async {
                            self.localDownloadCount -= 1
                            replyHandler(["path": destination.path] as NSDictionary, nil)
                        }
                    } catch {
                        DispatchQueue.main.async {
                            self.localDownloadCount -= 1
                            replyHandler(nil, "图片保存失败：\(error.localizedDescription)")
                        }
                    }
                }
            }
            return
        }
        if action == "frameSourcePaths" {
            let entries = body["entries"] as? [[String: Any]] ?? []
            replyHandler(["paths": resolveFrameSourcePaths(entries)] as NSDictionary, nil)
            return
        }
        if action == "frameSaveImage" {
            guard let encoded = body["data"] as? String, let data = Data(base64Encoded: encoded),
                  !data.isEmpty, data.count <= 120 * 1024 * 1024 else {
                replyHandler(nil, "相框图片数据为空或过大。")
                return
            }
            let rawName = body["name"] as? String ?? "相框图片.png"
            var name = URL(fileURLWithPath: rawName).lastPathComponent
            if name.isEmpty || name == "." { name = "相框图片.png" }
            if URL(fileURLWithPath: name).pathExtension.lowercased() != "png" {
                name = URL(fileURLWithPath: name).deletingPathExtension().lastPathComponent + ".png"
            }
            let followSource = body["followSource"] as? Bool ?? true
            let sourcePath = body["sourcePath"] as? String ?? ""
            var directory: URL?
            var fallback = false
            if followSource, frameSourcePaths.contains(sourcePath), FileManager.default.fileExists(atPath: sourcePath) {
                directory = URL(fileURLWithPath: sourcePath).deletingLastPathComponent()
            } else {
                fallback = followSource
                let rawDestination = body["destination"] as? String ?? ""
                if !rawDestination.isEmpty {
                    let expanded = (rawDestination as NSString).expandingTildeInPath
                    directory = URL(fileURLWithPath: expanded, isDirectory: true)
                } else if followSource {
                    directory = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
                }
            }
            guard let folder = directory else {
                replyHandler(nil, "请先关闭“保存到原图目录”，再选择统一保存位置。")
                return
            }
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let target = uniqueURL(folder.appendingPathComponent(name))
                try data.write(to: target, options: .atomic)
                notice("已保存：\(target.lastPathComponent)")
                replyHandler(["path": target.path, "directory": folder.path, "fallback": fallback] as NSDictionary, nil)
            } catch {
                replyHandler(nil, "图片保存失败：\(error.localizedDescription)")
            }
            return
        }
        if action == "copyImage" {
            guard let raw = body["url"] as? String,
                  let pageURL = message.frameInfo.request.url,
                  let url = URL(string: raw, relativeTo: pageURL)?.absoluteURL,
                  isWorkbench(url) else {
                replyHandler(nil, "图片地址无效。")
                return
            }
            URLSession.shared.dataTask(with: url) { data, _, error in
                DispatchQueue.main.async {
                    guard error == nil, let data = data, let image = NSImage(data: data) else {
                        replyHandler(nil, "图片读取失败。")
                        return
                    }
                    let pasteboard = NSPasteboard.general
                    pasteboard.clearContents()
                    var types: [NSPasteboard.PasteboardType] = []
                    var png: Data?
                    if let bitmap = NSBitmapImageRep(data: data) {
                        png = bitmap.representation(using: .png, properties: [:])
                        if png != nil { types.append(.png) }
                    }
                    let tiff = image.tiffRepresentation
                    if tiff != nil { types.append(.tiff) }
                    pasteboard.declareTypes(types, owner: nil)
                    if let png = png { pasteboard.setData(png, forType: .png) }
                    if let tiff = tiff { pasteboard.setData(tiff, forType: .tiff) }
                    guard !types.isEmpty else {
                        replyHandler(nil, "图片格式无法复制。")
                        return
                    }
                    replyHandler(["ok": true] as NSDictionary, nil)
                }
            }.resume()
            return
        }
        guard !filePanelOpen else { replyHandler(nil, "请先关闭当前文件选择窗口。"); return }
        filePanelOpen = true
        let finish: (Any?, String?) -> Void = { [weak self] value, error in
            self?.filePanelOpen = false
            replyHandler(value, error)
        }
        var initial: URL?
        if let path = body["path"] as? String, path.hasPrefix("/") || path.hasPrefix("~/") {
            let expanded = (path as NSString).expandingTildeInPath
            var isDirectory: ObjCBool = false
            if FileManager.default.fileExists(atPath: expanded, isDirectory: &isDirectory), isDirectory.boolValue {
                initial = URL(fileURLWithPath: expanded, isDirectory: true)
            }
        }
        if action == "saveImage" {
            let panel = NSSavePanel()
            panel.title = "保存透明PNG"
            panel.allowedContentTypes = [.png]
            panel.canCreateDirectories = true
            panel.nameFieldStringValue = (body["name"] as? String ?? "抠图.png")
            panel.directoryURL = initial
            panel.beginSheetModal(for: window) { response in
                if response == .OK, let path = panel.url?.path {
                    finish(["path": path] as NSDictionary, nil)
                } else {
                    finish(["cancelled": true] as NSDictionary, nil)
                }
            }
        } else {
            let outputFolder = action == "outputFolder" || action == "frameOutputFolder"
            let inputFiles = action == "inputFiles" || action == "inputMedia"
            let panel = NSOpenPanel()
            panel.title = action == "inputMedia" ? "选择图片、视频或音频素材" : action == "inputFiles" ? "选择一张或多张图片" : action == "inputFolder" ? "选择素材文件夹" : action == "frameOutputFolder" ? "选择相框图片保存目录" : "选择抠图保存文件夹"
            panel.canChooseFiles = inputFiles
            panel.canChooseDirectories = !inputFiles
            panel.allowsMultipleSelection = !outputFolder
            panel.canCreateDirectories = outputFolder
            panel.directoryURL = initial
            if action == "inputFiles" { panel.allowedContentTypes = [.image] }
            if action == "inputMedia" {
                var types: [UTType] = [.image, .movie, .audio]
                if let webM = UTType(filenameExtension: "webm") { types.append(webM) }
                panel.allowedContentTypes = types
            }
            panel.beginSheetModal(for: window) { response in
                guard response == .OK else { finish(["cancelled": true] as NSDictionary, nil); return }
                if outputFolder { finish(["path": panel.urls[0].path] as NSDictionary, nil) }
                else { finish(["paths": panel.urls.map { $0.path }] as NSDictionary, nil) }
            }
        }
    }

    /// 剧本、资产、调色页选本机文件：只把路径交给本机后台，不复制大文件。
    private func pickFiles(_ message: WKScriptMessage, _ reply: @escaping (Any?, String?) -> Void) {
        guard isShell(message.frameInfo.request.url), let body = message.body as? [String: Any], body["action"] as? String == "pick" else {
            reply(nil, "本机操作请求无效。")
            return
        }
        guard !filePanelOpen else { reply(nil, "请先关闭当前文件选择窗口。"); return }
        filePanelOpen = true
        let panel = NSOpenPanel()
        let place = body["place"] as? Bool ?? false       // 选存储位置：只能选文件夹，也可以新建
        panel.canChooseFiles = !place
        panel.canCreateDirectories = place
        panel.canChooseDirectories = body["folders"] as? Bool ?? false
        panel.allowsMultipleSelection = body["multiple"] as? Bool ?? true
        panel.prompt = place ? "放在这里" : "选择"
        if place, let at = body["at"] as? String, FileManager.default.fileExists(atPath: at) { panel.directoryURL = URL(fileURLWithPath: at, isDirectory: true) }
        panel.allowedContentTypes = (body["types"] as? [String] ?? []).compactMap { UTType(filenameExtension: $0) }
        panel.beginSheetModal(for: window) { response in
            self.filePanelOpen = false
            reply(["paths": response == .OK ? panel.urls.map { $0.path } : []] as NSDictionary, nil)
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard isWorkbench(frame.request.url) else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.title = parameters.allowsDirectories ? "选择素材文件夹" : "选择图片、视频或音频素材"
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = !parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { response in
            let urls = response == .OK ? panel.urls : []
            if self.isFramePage(frame) { self.framePendingSelection = urls }
            completionHandler(response == .OK ? urls : nil)
        }
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard isWorkbench(frame.request.url) else { completionHandler(); return }
        let alert = NSAlert()
        alert.messageText = brand
        alert.informativeText = message
        alert.addButton(withTitle: "好")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard isWorkbench(frame.request.url) else { completionHandler(false); return }
        let alert = NSAlert()
        alert.messageText = brand
        alert.informativeText = message
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "确定")
        alert.beginSheetModal(for: window) { response in completionHandler(response == .alertSecondButtonReturn) }
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        guard isWorkbench(frame.request.url) else { completionHandler(nil); return }
        let alert = NSAlert()
        alert.messageText = brand
        alert.informativeText = prompt
        let field = NSTextField(string: defaultText ?? "")
        field.frame = NSRect(x: 0, y: 0, width: 360, height: 28)
        alert.accessoryView = field
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { response in completionHandler(response == .alertFirstButtonReturn ? field.stringValue : nil) }
    }

    private func track(_ download: WKDownload) {
        exports[ObjectIdentifier(download)] = Export(download: download)
        download.delegate = self
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { track(download) }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { track(download) }
    private func uniqueURL(_ requested: URL) -> URL {
        let taken = Set(exports.values.compactMap { $0.destination?.path })
        var candidate = requested
        var index = 2
        while FileManager.default.fileExists(atPath: candidate.path) || taken.contains(candidate.path) {
            let ext = requested.pathExtension
            let stem = requested.deletingPathExtension().lastPathComponent
            candidate = requested.deletingLastPathComponent().appendingPathComponent("\(stem)-\(index)" + (ext.isEmpty ? "" : ".\(ext)"))
            index += 1
        }
        return candidate
    }
    private func notice(_ message: String, persistent: Bool = false) {
        downloadNotice += 1
        let token = downloadNotice
        downloadLabel.stringValue = message
        downloadLabel.toolTip = message
        if noticeView.isHidden {
            noticeView.alphaValue = 0
            noticeView.isHidden = false
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.25
                noticeView.animator().alphaValue = 1
            }
        }
        if !persistent {
            DispatchQueue.main.asyncAfter(deadline: .now() + 8) {
                guard self.downloadNotice == token else { return }
                NSAnimationContext.runAnimationGroup({ context in
                    context.duration = 0.3
                    self.noticeView.animator().alphaValue = 0
                }, completionHandler: {
                    if self.downloadNotice == token { self.noticeView.isHidden = true }
                })
            }
        }
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard let directory = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first else {
            completionHandler(nil); exports.removeValue(forKey: ObjectIdentifier(download)); return
        }
        // 第一次用「下载」文件夹时系统会弹窗问权限。放到后台等，窗口不会卡住。
        notice("正在保存。如果系统询问，请允许使用「下载」文件夹。", persistent: true)
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result { _ = try FileManager.default.contentsOfDirectory(atPath: directory.path) }
            DispatchQueue.main.async { self.place(download, in: directory, named: suggestedFilename, access: result, completionHandler) }
        }
    }
    private func place(_ download: WKDownload, in directory: URL, named suggestedFilename: String,
                       access: Result<Void, Error>, _ completionHandler: @escaping (URL?) -> Void) {
        do {
            try access.get()
            let name = URL(fileURLWithPath: suggestedFilename).lastPathComponent
            let target = uniqueURL(directory.appendingPathComponent(name.isEmpty || name == "." ? (brand + "导出") : name))
            let temporary = directory.appendingPathComponent(".zimu-\(UUID().uuidString).download")
            exports[ObjectIdentifier(download)] = Export(download: download, temporary: temporary, destination: target)
            notice("正在保存：\(target.lastPathComponent)", persistent: true)
            completionHandler(temporary)
        } catch {
            completionHandler(nil)
            exports.removeValue(forKey: ObjectIdentifier(download))
            notice("无法保存文件：\(error.localizedDescription)")
        }
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let item = exports.removeValue(forKey: ObjectIdentifier(download)),
              let temporary = item.temporary, let requested = item.destination else { return }
        do {
            let destination = uniqueURL(requested)
            try FileManager.default.moveItem(at: temporary, to: destination)
            notice("已保存到下载文件夹：\(destination.lastPathComponent)")
        } catch {
            notice("保存未完成，临时文件保留在：\(temporary.path)", persistent: true)
        }
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        exports.removeValue(forKey: ObjectIdentifier(download))
        notice("下载未完成：\(error.localizedDescription)", persistent: true)
    }
    func download(_ download: WKDownload, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, decisionHandler: @escaping (WKDownload.RedirectPolicy) -> Void) {
        decisionHandler(isWorkbench(request.url) ? .allow : .cancel)
    }
}

let app = NSApplication.shared
if let identifier = Bundle.main.bundleIdentifier,
   let existing = NSRunningApplication.runningApplications(withBundleIdentifier: identifier)
       .first(where: { $0.processIdentifier != ProcessInfo.processInfo.processIdentifier }) {
    existing.activate(options: [.activateAllWindows, .activateIgnoringOtherApps])
    exit(0)
}
let controller = WorkbenchController()
app.setActivationPolicy(.regular)
app.delegate = controller
app.run()
