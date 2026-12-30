require 'pathname'

# The noli-mesh local Expo module: Swift over Mesh Core's NoliMesh.xcframework
# (the node, its key protector, network and lifecycle hooks) and the loopback
# transport in ios/Transport (listeners, forwarder, exchange). Mesh Core comes
# verified from vendor/: `node apps/mobile/modules/noli-mesh/scripts/mesh-core.mts
# fetch ios android`, pinned by
# mesh-core.lock.json. pod install fails without it rather than build against
# a different library.
mesh_core_link = File.join(__dir__, 'vendor', 'mesh-core', 'ios')
unless File.directory?(File.join(mesh_core_link, 'NoliMesh.xcframework'))
  raise "NoliMeshRuntime: Mesh Core is not fetched (#{mesh_core_link} has no NoliMesh.xcframework). " \
        "Run: node apps/mobile/modules/noli-mesh/scripts/mesh-core.mts fetch ios android"
end
# The fetch switches `vendor/mesh-core/ios` (a symlink) atomically between
# verified copies. Resolve it once, so the whole build reads one copy, and
# because CocoaPods does not list files through a symlinked directory.
mesh_core_root = File.realpath(mesh_core_link)
mesh_core = Pathname.new(mesh_core_root).relative_path_from(Pathname.new(__dir__)).to_s

# The module needs mobile_c_abi 3 exactly: it calls the LAN-direct and Headscale
# exports ABI 3 added (on top of noli_mesh_dial_forwarded), and the lock pins a
# release with it. Any other header is a stale or foreign package, so pod install
# stops rather than build against it.
header = File.read(File.join(mesh_core_root, 'noli_mesh.h'))
abi = header[/^\s*#define\s+NOLI_MESH_ABI_VERSION\s+(\d+)[uU]?\b/, 1]
raise "NoliMeshRuntime: #{mesh_core_root}/noli_mesh.h declares no NOLI_MESH_ABI_VERSION" if abi.nil?
unless abi == '3'
  raise "NoliMeshRuntime: #{mesh_core_root}/noli_mesh.h is mobile_c_abi #{abi}; this module needs 3. " \
        "Run: node apps/mobile/modules/noli-mesh/scripts/mesh-core.mts fetch ios android"
end

Pod::Spec.new do |s|
  s.name           = 'NoliMeshRuntime'
  s.version        = '0.2.0'
  s.summary        = 'Noli Mesh for the phone: the Mesh Core node and a loopback listener per paired machine'
  s.homepage       = 'https://github.com/Noli-HQ/noli-mobile'
  s.license        = 'AGPL-3.0-only'
  s.author         = 'Noli'
  s.platforms      = { ios: '18.0' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/Noli-HQ/noli-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # ios/Transport is also a Swift package of its own, for `swift test` on a Mac.
  s.source_files = 'ios/*.swift', 'ios/Transport/Sources/NoliMeshTransport/*.swift'
  # Mesh Core's link rule (manifest `link`): one Go runtime per app, plus
  # CoreFoundation, Security and libresolv.
  s.vendored_frameworks = File.join(mesh_core, 'NoliMesh.xcframework')
  s.frameworks = 'CoreFoundation', 'Security', 'Network'
  s.libraries = 'resolv'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
  }
end
