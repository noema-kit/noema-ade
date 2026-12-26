// Shows a page in WebKit, which ADE's window draws with, for
// `scripts/test.mjs`: in a window off every screen, which nobody sees and
// which never takes the keys from the person at work.
//
//   webkit WIDTH HEIGHT ADDRESS
import AppKit
import WebKit

/// Says it has the keys, so that its page takes itself for the one in front, as ADE's window is while a person uses it.
final class Unseen: NSWindow {
    override var isKeyWindow: Bool { true }
}

let arguments = CommandLine.arguments
let size = NSSize(width: Double(arguments[1])!, height: Double(arguments[2])!)
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let view = WKWebView(frame: NSRect(origin: .zero, size: size))
let window = Unseen(contentRect: NSRect(origin: NSPoint(x: -30000, y: -30000), size: size), styleMask: .borderless, backing: .buffered, defer: false)
window.contentView = view
window.orderFrontRegardless()
window.makeFirstResponder(view)
// WebKit draws no frame for a window it finds covered, as one off every screen is. Its own tests switch that off the same way.
view.perform(Selector(("_setWindowOcclusionDetectionEnabled:")), with: nil)
view.load(URLRequest(url: URL(string: arguments[3])!))
app.run()
