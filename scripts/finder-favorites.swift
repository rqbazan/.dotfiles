#!/usr/bin/swift -suppress-warnings
// The Favorites of Finder's sidebar. Run by scripts/post-bootstrap.sh; safe to repeat.
//
//   finder-favorites.swift               print them, one per line: a path, or the URL of what isn't a folder
//   finder-favorites.swift <folder>...   make them exactly these folders, in this order
//
// Exit 0 when they match (it prints "unchanged" or "set"), 1 when the list can't be read or changed,
// 2 when a folder doesn't exist.
// macOS has no command for this: LSSharedFileList is the API Finder's own list is kept with. Apple deprecated it in
// 10.11 and still keeps it working (checked on macOS 26); if a release drops it, this exits 1.
import CoreServices
import Foundation

func fail(_ message: String, _ code: Int32) -> Never {
  FileHandle.standardError.write(Data("finder-favorites: \(message)\n".utf8))
  exit(code)
}

guard let list = LSSharedFileListCreate(nil, kLSSharedFileListFavoriteItems.takeUnretainedValue(), nil)?
  .takeRetainedValue()
else { fail("can't open Finder's favorites", 1) }

func items() -> [LSSharedFileListItem] {
  var seed: UInt32 = 0
  return LSSharedFileListCopySnapshot(list, &seed)?.takeRetainedValue() as? [LSSharedFileListItem] ?? []
}

// What an item points at: a folder's path, or the URL of something else (AirDrop, Recents, a server).
func target(_ item: LSSharedFileListItem) -> String {
  let flags = UInt32(kLSSharedFileListNoUserInteraction | kLSSharedFileListDoNotMountVolumes)
  guard let url = LSSharedFileListItemCopyResolvedURL(item, flags, nil)?.takeRetainedValue() as URL? else {
    return "?"
  }
  return url.isFileURL ? url.standardizedFileURL.path : url.absoluteString
}

let args = Array(CommandLine.arguments.dropFirst())
if args.isEmpty {
  items().map(target).forEach { print($0) }
  exit(0)
}

let wanted = args.map { URL(fileURLWithPath: ($0 as NSString).expandingTildeInPath, isDirectory: true).standardizedFileURL }
for url in wanted {
  var isDir: ObjCBool = false
  guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue else {
    fail("\(url.path) is not a folder", 2)
  }
}

if items().map(target) == wanted.map(\.path) {
  print("unchanged")
  exit(0)
}

// kLSSharedFileListItemLast is a marker, not an object: Swift would retain it and crash. So the insert is called as
// C calls it, with the marker as a plain pointer.
typealias Insert = @convention(c) (
  LSSharedFileList, UnsafeRawPointer?, CFString?, OpaquePointer?, CFURL, CFDictionary?, CFArray?
) -> UnsafeRawPointer?
let anywhere = UnsafeMutableRawPointer(bitPattern: -2) // RTLD_DEFAULT
guard let insertFn = dlsym(anywhere, "LSSharedFileListInsertItemURL"),
  let lastMarker = dlsym(anywhere, "kLSSharedFileListItemLast")
else { fail("this macOS has no LSSharedFileListInsertItemURL", 1) }
let insert = unsafeBitCast(insertFn, to: Insert.self)
let last = lastMarker.load(as: UnsafeRawPointer?.self)

LSSharedFileListRemoveAllItems(list)
for url in wanted {
  _ = insert(list, last, nil, nil, url as CFURL, nil, nil)
}
guard items().map(target) == wanted.map(\.path) else {
  fail("Finder's favorites didn't change: \(items().map(target).joined(separator: ", "))", 1)
}
print("set")
