import AppKit
import CoreGraphics
import Darwin

final class Pointer {
    private var buttons = 0
    func post(x: Int, y: Int, buttons next: Int) {
        guard x != 0 || y != 0 || next != buttons,
              let position = CGEvent(source: nil)?.location else { return }
        func send(_ type: CGEventType, _ point: CGPoint, _ button: Int) {
            CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point,
                    mouseButton: button == 2 ? .right : .left)?.post(tap: .cghidEventTap)
        }
        if next != buttons {
            if buttons != 0 { send(buttons == 2 ? .rightMouseUp : .leftMouseUp, position, buttons) }
            if next != 0 { send(next == 2 ? .rightMouseDown : .leftMouseDown, position, next) }
            buttons = next
        }
        if x != 0 || y != 0 {
            let movement: CGEventType = next == 0 ? .mouseMoved : (next == 2 ? .rightMouseDragged : .leftMouseDragged)
            send(movement, CGPoint(x: position.x + CGFloat(x), y: position.y + CGFloat(y)), next)
        }
    }
}

guard CommandLine.arguments.count == 2 else { exit(1) }
let directory = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let fifo = directory.appendingPathComponent("pointer.fifo").path
let permission = directory.appendingPathComponent("permission")
signal(SIGPIPE, SIG_IGN)
let fd = open(fifo, O_RDWR | O_NONBLOCK)
guard fd >= 0 else { exit(1) }

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
DispatchQueue.main.async {
    if !CGPreflightPostEventAccess() { _ = CGRequestPostEventAccess() }
}
DispatchQueue.global(qos: .userInteractive).async {
    let pointer = Pointer()
    var pending = Data()
    var watch = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
    var nextStatus = Date.distantPast
    var permitted = false
    while true {
        if Date() >= nextStatus {
            permitted = CGPreflightPostEventAccess()
            try? (permitted ? "allowed" : "pending").write(to: permission, atomically: true, encoding: .utf8)
            nextStatus = Date().addingTimeInterval(0.4)
        }
        if poll(&watch, 1, 200) <= 0 {
            pointer.post(x: 0, y: 0, buttons: 0)
            continue
        }
        var buffer = [UInt8](repeating: 0, count: 1024)
        let count = read(fd, &buffer, buffer.count)
        guard count > 0 else { continue }
        pending.append(contentsOf: buffer.prefix(count))
        while let newline = pending.firstIndex(of: 10) {
            let fields = String(decoding: pending[..<newline], as: UTF8.self).split(separator: ",")
            pending.removeSubrange(...newline)
            guard permitted, fields.count == 3, let x = Int(fields[0]), let y = Int(fields[1]),
                  let buttons = Int(fields[2]), (-127...127).contains(x), (-127...127).contains(y),
                  (0...2).contains(buttons) else { continue }
            pointer.post(x: x, y: y, buttons: buttons)
        }
        if pending.count > 128 { pending.removeAll() }
    }
}
app.run()
