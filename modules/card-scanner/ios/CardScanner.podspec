Pod::Spec.new do |s|
  s.name = 'CardScanner'
  s.version = '1.0.0'
  s.summary = 'On-device card text and Pokémon figure recognition'
  s.description = s.summary
  s.license = { :type => 'MIT' }
  s.author = 'Pocket Trainer'
  s.homepage = 'https://github.com/ReallyBadNews/pokedex'
  s.platforms = { :ios => '16.4' }
  s.source = { :git => 'https://github.com/ReallyBadNews/pokedex.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'CoreImage', 'CoreML', 'ImageIO', 'AVFoundation', 'CoreMedia'
  s.source_files = '**/*.swift'
  s.resource_bundles = { 'CardScannerModels' => ['PokemonFigures.mlmodelc'] }
  s.swift_version = '5.9'
end
