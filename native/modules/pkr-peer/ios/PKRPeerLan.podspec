Pod::Spec.new do |s|
  s.name = 'PKRPeerLan'
  s.version = '1.0.0'
  s.summary = 'Local encrypted PKR hand journal transport'
  s.description = s.summary
  s.license = { :type => 'MIT' }
  s.author = 'PKR'
  s.homepage = 'https://mypkr.app'
  s.platforms = { :ios => '15.1' }
  s.source = { :git => 'https://github.com/jeemit1-art/pkr-reloaded.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.swift_version = '5.9'
end
