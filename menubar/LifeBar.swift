// LifeBar — menu bar companion for the life dashboard.
// - Title shows the next event or the number of open todos.
// - Menu lists today's agenda; clicking a todo marks it done.
// - ⌃⌥K (global) opens quick capture; text goes through DeepSeek and is applied.
// - 08:50 / 23:00 notifications as a fallback for the WeChat reminders.
import AppKit
import Carbon.HIToolbox

let serverURL = URL(string: ProcessInfo.processInfo.environment["LIFE_DASHBOARD_URL"] ?? "http://23.100.105.54:8787")!

struct Item: Decodable { let id: Int; let kind: String; let title: String; let time: String; let done: Int; let day: String? }
struct DayBundle: Decodable {
    let today: String; let items: [Item]; let tomorrow: [Item]; let overdue: [Item]
    let summary: String; let plan_from_yesterday: String; let ai: Bool?
}

final class App: NSObject, NSApplicationDelegate, NSMenuDelegate {
    let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    var bundle: DayBundle?
    var lastError: String?
    var hotKeyRef: EventHotKeyRef?

    func applicationDidFinishLaunching(_ n: Notification) {
        status.button?.title = "☀︎"
        let menu = NSMenu(); menu.delegate = self; status.menu = menu
        registerHotKey()
        refresh()
        Timer.scheduledTimer(withTimeInterval: 300, repeats: true) { [weak self] _ in self?.refresh() }
        Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in self?.checkReminders() }
    }

    // MARK: networking
    func request(_ path: String, method: String = "GET", body: [String: Any]? = nil, done: @escaping (Data?, String?) -> Void) {
        var req = URLRequest(url: serverURL.appendingPathComponent(path))
        if path.contains("?") { req = URLRequest(url: URL(string: serverURL.absoluteString + "/" + path)!) }
        req.httpMethod = method; req.timeoutInterval = 60
        if let body = body {
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        URLSession.shared.dataTask(with: req) { data, resp, err in
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            var msg: String? = err?.localizedDescription
            if err == nil && code >= 400 {
                msg = (try? JSONSerialization.jsonObject(with: data ?? Data()) as? [String: Any])?["error"] as? String ?? "HTTP \(code)"
            }
            DispatchQueue.main.async { done(msg == nil ? data : nil, msg) }
        }.resume()
    }

    func refresh() {
        request("api/day") { data, err in
            if let data = data, let b = try? JSONDecoder().decode(DayBundle.self, from: data) {
                self.bundle = b; self.lastError = nil
            } else { self.lastError = err ?? "数据解析失败" }
            self.updateTitle()
        }
    }

    func minutes(_ t: String) -> Int? {
        let p = t.split(separator: ":"); guard p.count == 2, let h = Int(p[0]), let m = Int(p[1].prefix(2)) else { return nil }
        return h * 60 + m
    }

    func updateTitle() {
        guard let b = bundle else { status.button?.title = "☀︎ !"; return }
        let now = Calendar.current.component(.hour, from: Date()) * 60 + Calendar.current.component(.minute, from: Date())
        let next = b.items.filter { $0.kind == "event" && $0.done == 0 }
            .compactMap { i -> (Int, Item)? in minutes(i.time).map { ($0, i) } }
            .filter { $0.0 >= now - 10 }.sorted { $0.0 < $1.0 }.first
        let open = b.items.filter { $0.kind == "todo" && $0.done == 0 }.count + b.overdue.count
        let hour = Calendar.current.component(.hour, from: Date())
        if (hour >= 22 || hour < 3) && b.summary.trimmingCharacters(in: .whitespaces).isEmpty {
            status.button?.title = "🌙 写总结"
        } else if let (_, ev) = next {
            status.button?.title = "☀︎ \(ev.time.prefix(5)) \(ev.title.prefix(10))"
        } else {
            status.button?.title = open > 0 ? "☀︎ \(open)" : "☀︎"
        }
    }

    // MARK: menu
    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        refresh()
        if let err = lastError { menu.addItem(withTitle: "⚠️ \(err)", action: nil, keyEquivalent: "") }
        if let b = bundle {
            if !b.plan_from_yesterday.isEmpty { menu.addItem(withTitle: "📌 \(b.plan_from_yesterday.prefix(40))", action: nil, keyEquivalent: "") }
            let items = b.items.sorted { ($0.done, minutes($0.time) ?? 9999) < ($1.done, minutes($1.time) ?? 9999) }
            if items.isEmpty { menu.addItem(withTitle: "今天还没有安排", action: nil, keyEquivalent: "") }
            for i in items {
                let label = i.kind == "event" ? "🕒 \(i.time.isEmpty ? "全天" : i.time)  \(i.title)" : "\(i.done == 1 ? "✓" : "○")  \(i.title)"
                let mi = NSMenuItem(title: String(label.prefix(60)), action: i.kind == "todo" ? #selector(toggle(_:)) : nil, keyEquivalent: "")
                mi.target = self; mi.tag = i.id; mi.representedObject = i.done
                menu.addItem(mi)
            }
            if !b.overdue.isEmpty {
                menu.addItem(.separator())
                menu.addItem(withTitle: "⚠️ 之前没做完 \(b.overdue.count) 件", action: nil, keyEquivalent: "")
                for i in b.overdue.prefix(5) {
                    let mi = NSMenuItem(title: "○  \(i.title.prefix(50))", action: #selector(toggle(_:)), keyEquivalent: "")
                    mi.target = self; mi.tag = i.id; mi.representedObject = 0; menu.addItem(mi)
                }
            }
        }
        menu.addItem(.separator())
        let cap = NSMenuItem(title: "记一笔…  (⌃⌥K)", action: #selector(captureFromMenu), keyEquivalent: ""); cap.target = self; menu.addItem(cap)
        let open = NSMenuItem(title: "打开工作台", action: #selector(openDashboard), keyEquivalent: "o"); open.target = self; menu.addItem(open)
        menu.addItem(.separator())
        let quit = NSMenuItem(title: "退出", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"); menu.addItem(quit)
    }

    @objc func toggle(_ sender: NSMenuItem) {
        let done = (sender.representedObject as? Int ?? 0) == 0
        request("api/items/\(sender.tag)", method: "PATCH", body: ["done": done]) { _, err in
            if let err = err { self.notify("没改成", err) }
            self.refresh()
        }
    }

    @objc func openDashboard() { NSWorkspace.shared.open(serverURL) }

    // MARK: capture
    @objc func captureFromMenu() { capture(prompt: "记一笔", hint: "比如：明天下午 3 点开会 / 买酱油 / 今天网球很累") }

    func capture(prompt: String, hint: String) {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = prompt; alert.informativeText = hint
        alert.addButton(withTitle: "记下"); alert.addButton(withTitle: "取消")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 360, height: 24))
        field.placeholderString = "想到什么写什么"
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let text = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        if bundle?.ai == true {
            request("api/ai/organize", method: "POST", body: ["text": text]) { data, err in
                guard let data = data, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let actions = obj["actions"] as? [[String: Any]] else {
                    return self.saveNote(text, reason: err)
                }
                self.request("api/ai/apply", method: "POST", body: ["actions": actions]) { _, err2 in
                    if let err2 = err2 { return self.saveNote(text, reason: err2) }
                    self.notify("记下了", (obj["reply"] as? String) ?? "已整理 \(actions.count) 项")
                    self.refresh()
                }
            }
        } else { saveNote(text, reason: nil) }
    }

    func saveNote(_ text: String, reason: String?) {
        request("api/entries", method: "POST", body: ["text": text, "kind": "note"]) { _, err in
            self.notify(err == nil ? "记到随手记了" : "保存失败", err ?? reason ?? text)
            self.refresh()
        }
    }

    // MARK: reminders (fallback for WeChat)
    func checkReminders() {
        updateTitle()
        let f = DateFormatter(); f.dateFormat = "HH:mm"; let hm = f.string(from: Date())
        f.dateFormat = "yyyy-MM-dd"; let day = f.string(from: Date())
        let d = UserDefaults.standard
        if hm >= "08:50" && hm < "09:40" && d.string(forKey: "morning") != day {
            d.set(day, forKey: "morning")
            refresh()
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                let b = self.bundle
                let open = (b?.items.filter { $0.done == 0 }.count ?? 0)
                self.notify("早上好 ☀️", open > 0 ? "今天有 \(open) 件事\((b?.overdue.isEmpty ?? true) ? "" : "，另有 \(b!.overdue.count) 件之前没做完")。点菜单栏看看。" : "今天还没有安排，想到什么就记一笔。")
            }
        }
        if hm >= "23:00" && hm < "23:50" && d.string(forKey: "evening") != day {
            d.set(day, forKey: "evening")
            if bundle?.summary.trimmingCharacters(in: .whitespaces).isEmpty ?? true {
                capture(prompt: "今天过得怎么样？🌙", hint: "一两句就行：做了什么、状态、睡得好不好。")
            }
        }
    }

    func notify(_ title: String, _ body: String) {
        let esc = { (s: String) in s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") }
        let p = Process(); p.launchPath = "/usr/bin/osascript"
        p.arguments = ["-e", "display notification \"\(esc(body))\" with title \"\(esc(title))\""]
        try? p.run()
    }

    // MARK: global hotkey ⌃⌥K
    func registerHotKey() {
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, ctx in
            let app = Unmanaged<App>.fromOpaque(ctx!).takeUnretainedValue()
            DispatchQueue.main.async { app.captureFromMenu() }
            return noErr
        }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), nil)
        let id = EventHotKeyID(signature: OSType(0x4C494645), id: 1)
        RegisterEventHotKey(UInt32(kVK_ANSI_K), UInt32(controlKey | optionKey), id, GetApplicationEventTarget(), 0, &hotKeyRef)
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
