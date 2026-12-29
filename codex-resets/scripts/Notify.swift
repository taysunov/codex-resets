// Copyright (C) 2026 taysunov
// SPDX-License-Identifier: GPL-3.0-only
import AppKit
import UserNotifications

// Separate notification identity. Only the user's click can open a source link.
final class Alerts: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    let center = UNUserNotificationCenter.current()
    func applicationDidFinishLaunching(_ notification: Notification) {
        center.delegate = self
        let args = CommandLine.arguments
        if args.count == 1 {
            DispatchQueue.main.asyncAfter(deadline: .now()+3) { NSApp.terminate(nil) }
            return
        }
        if args[1] == "authorize" {
            center.requestAuthorization(options: [.alert, .sound]) { granted, error in
                print(granted ? "authorized" : "denied")
                exit(granted ? 0 : 2)
            }
        } else {
            center.getNotificationSettings { settings in
                let enabled = settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
                if args[1] == "status" {
                    print(enabled ? "authorized" : (settings.authorizationStatus == .notDetermined ? "undecided" : "denied"))
                    exit(0)
                }
                guard enabled, args.count == 7, args[1] == "notify" else { exit(2) }
                let content = UNMutableNotificationContent()
                content.title = args[2]
                content.subtitle = args[3]
                content.body = args[4]
                content.sound = .default
                content.userInfo = ["url":args[5]]
                self.center.add(UNNotificationRequest(identifier: args[6], content: content, trigger: nil)) { error in
                    if let error = error { print(error.localizedDescription); exit(3) }
                    print("accepted")
                    exit(0)
                }
            }
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
          withCompletionHandler completion: @escaping (UNNotificationPresentationOptions) -> Void) {
        completion([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
          withCompletionHandler completion: @escaping () -> Void) {
        if response.actionIdentifier == UNNotificationDefaultActionIdentifier,
           let s = response.notification.request.content.userInfo["url"] as? String,
           s.range(of:"^https://x[.]com/[A-Za-z0-9_]{1,15}/status/[0-9]{10,22}$",options:.regularExpression) != nil,
           let url = URL(string:s) {
            NSWorkspace.shared.open(url)
        }
        completion()
    }
}
let app = NSApplication.shared
let handler = Alerts()
app.setActivationPolicy(.accessory)
app.delegate = handler
app.run()
