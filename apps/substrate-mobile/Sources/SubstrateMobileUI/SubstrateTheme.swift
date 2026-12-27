import SwiftUI

public enum SubstrateTheme {
    // Canon / Rams restraint: monochrome surface hierarchy with sparse semantic signals.
    public static let paper = Color(red: 0.985, green: 0.985, blue: 0.980)
    public static let surface = Color.white
    public static let ink = Color(red: 0.09, green: 0.09, blue: 0.10)
    public static let secondaryInk = Color(red: 0.42, green: 0.42, blue: 0.45)
    public static let hairline = Color.black.opacity(0.09)

    public static let working = Color(red: 0.12, green: 0.42, blue: 0.85)
    public static let replied = Color(red: 0.12, green: 0.56, blue: 0.34)
    public static let attention = Color(red: 0.82, green: 0.44, blue: 0.06)
    public static let danger = Color(red: 0.78, green: 0.18, blue: 0.18)
    public static let offline = Color(red: 0.54, green: 0.54, blue: 0.58)
}

public struct StatusDot: View {
    public let color: Color
    public let pulsing: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pulse = false

    public init(color: Color, pulsing: Bool = false) {
        self.color = color
        self.pulsing = pulsing
    }

    public var body: some View {
        Circle()
            .fill(color)
            .frame(width: 8, height: 8)
            .scaleEffect(pulsing && !reduceMotion && pulse ? 1.25 : 1.0)
            .opacity(pulsing && !reduceMotion && pulse ? 0.65 : 1.0)
            .onAppear {
                if pulsing && !reduceMotion {
                    withAnimation(.easeInOut(duration: 1.0).repeatForever(autoreverses: true)) {
                        pulse = true
                    }
                }
            }
    }
}

public struct PillBadge: View {
    public let text: String
    public let tint: Color

    public init(_ text: String, tint: Color = SubstrateTheme.secondaryInk) {
        self.text = text
        self.tint = tint
    }

    public var body: some View {
        Text(text)
            .font(.caption2.weight(.medium))
            .foregroundStyle(tint)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(tint.opacity(0.11), in: Capsule())
    }
}
