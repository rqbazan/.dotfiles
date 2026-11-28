#!/usr/bin/swift
// Whether this Mac's network is one to save data on, as macOS sees it. Read by src/network.ts (before a run that
// installs) and tests/mise.toml's image task (before pulling the base image).
//
//   expensive    macOS counts it as costly: cellular, or a phone's hotspot (which macOS marks by itself)
//   constrained  Low Data Mode is on for it (System Settings → Wi-Fi or Network → the network's Details)
//
// Prints the ones that are on, separated by a space, or "none"; exit 0. Anything else (no answer from macOS
// within 5 s, no swift) means it couldn't tell.
import Foundation
import Network

let monitor = NWPathMonitor()
monitor.pathUpdateHandler = { path in
  let flags = [path.isExpensive ? "expensive" : nil, path.isConstrained ? "constrained" : nil].compactMap { $0 }
  print(flags.isEmpty ? "none" : flags.joined(separator: " "))
  exit(0)
}
monitor.start(queue: .main)
DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
  FileHandle.standardError.write(Data("metered.swift: macOS didn't say how the network is\n".utf8))
  exit(1)
}
dispatchMain()
