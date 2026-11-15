import SwiftUI
import UIKit

/// Gentle snow behind the terminal, using a particle emitter instead of WebGL.
struct Snowfall: UIViewRepresentable {
    func makeUIView(context: Context) -> SnowView { SnowView() }
    func updateUIView(_ uiView: SnowView, context: Context) {}

    final class SnowView: UIView {
        private let emitter = CAEmitterLayer()

        override init(frame: CGRect) {
            super.init(frame: frame)
            isUserInteractionEnabled = false
            backgroundColor = .clear

            let flake = CAEmitterCell()
            flake.contents = Self.flakeImage.cgImage
            flake.contentsScale = Self.flakeImage.scale
            flake.birthRate = 6
            flake.lifetime = 18
            flake.velocity = 28
            flake.velocityRange = 14
            flake.emissionLongitude = .pi
            flake.emissionRange = .pi / 10
            flake.xAcceleration = 3
            flake.yAcceleration = 4
            flake.spin = 0.4
            flake.spinRange = 1.2
            flake.scale = 0.7
            flake.scaleRange = 0.4
            flake.alphaRange = 0.4
            flake.color = UIColor.white.withAlphaComponent(0.6).cgColor

            emitter.emitterShape = .line
            emitter.emitterCells = [flake]
            emitter.beginTime = CACurrentMediaTime() - 18 // start mid-fall, not from an empty sky
            layer.addSublayer(emitter)
        }

        required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

        override func layoutSubviews() {
            super.layoutSubviews()
            emitter.frame = bounds
            emitter.emitterPosition = CGPoint(x: bounds.midX, y: -10)
            emitter.emitterSize = CGSize(width: bounds.width * 1.3, height: 1)
        }

        private static let flakeImage: UIImage = {
            UIGraphicsImageRenderer(size: CGSize(width: 12, height: 12)).image { context in
                UIColor.white.setFill()
                context.cgContext.fillEllipse(in: CGRect(x: 2, y: 2, width: 8, height: 8))
            }
        }()
    }
}
