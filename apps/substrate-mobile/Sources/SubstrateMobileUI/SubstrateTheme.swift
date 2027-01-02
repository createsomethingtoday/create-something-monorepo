import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

public enum SubstrateTheme {
    private static func dynamic(light: (CGFloat, CGFloat, CGFloat, CGFloat),
                                dark: (CGFloat, CGFloat, CGFloat, CGFloat)) -> Color {
        #if canImport(UIKit)
        Color(UIColor { traits in
            let c = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: c.0, green: c.1, blue: c.2, alpha: c.3)
        })
        #elseif canImport(AppKit)
        Color(NSColor(name: nil) { appearance in
            let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            let c = isDark ? dark : light
            return NSColor(red: c.0, green: c.1, blue: c.2, alpha: c.3)
        })
        #else
        Color(red: light.0, green: light.1, blue: light.2, opacity: light.3)
        #endif
    }

    // Adaptive Canon / Rams palette: warm architectural Paper (Light) + distinct-step Obsidian (Dark).
    public static let paper = dynamic(
        light: (0.973, 0.973, 0.965, 1.0), // #F8F8F6
        dark: (0.027, 0.027, 0.035, 1.0)   // #070709 (deep obsidian canvas)
    )
    public static let surface = dynamic(
        light: (1.000, 1.000, 1.000, 1.0), // #FFFFFF
        dark: (0.082, 0.082, 0.098, 1.0)   // #151519 (clear step above canvas)
    )
    public static let surfaceMuted = dynamic(
        light: (0.945, 0.945, 0.933, 1.0), // #F1F1EE
        dark: (0.137, 0.137, 0.165, 1.0)   // #23232A (clearly separated inputs & secondary controls)
    )
    public static let ink = dynamic(
        light: (0.082, 0.082, 0.094, 1.0), // #151518
        dark: (0.961, 0.961, 0.969, 1.0)   // #F5F5F7
    )
    public static let secondaryInk = dynamic(
        light: (0.330, 0.330, 0.365, 1.0), // #54545D
        dark: (0.769, 0.769, 0.808, 1.0)   // #C4C4CE (>10:1 on Obsidian surface)
    )
    public static let selectedSurface = dynamic(
        light: (0.945, 0.945, 0.933, 1.0), // #F1F1EE (subtle tinted surface for selected Space)
        dark: (0.125, 0.129, 0.161, 1.0)   // #202129 (subtle lifted surface for selected Space)
    )
    // Quiet recessed track + clearly separated selected thumb for segmented controls (reserves actionFill for primary CTAs).
    public static let segmentTrackFill = dynamic(
        light: (0.875, 0.875, 0.855, 1.0), // #DFDFDA (clear contrast against Paper card)
        dark: (0.047, 0.047, 0.059, 1.0)   // #0C0C0F (recessed below Obsidian card)
    )
    public static let segmentSelectedFill = dynamic(
        light: (1.000, 1.000, 1.000, 1.0), // #FFFFFF
        dark: (0.247, 0.251, 0.306, 1.0)   // #3F404E (high luminance step above track)
    )
    public static let hairline = dynamic(
        light: (0.000, 0.000, 0.000, 0.080),
        dark: (1.000, 1.000, 1.000, 0.120)
    )
    public static let strongBorder = dynamic(
        light: (0.082, 0.082, 0.094, 0.22),
        dark: (0.957, 0.957, 0.965, 0.24)
    )

    // Explicit primary action & disabled pairs (WCAG AAA in both Light and Dark).
    public static let actionFill = dynamic(
        light: (0.082, 0.082, 0.094, 1.0), // #151518
        dark: (0.957, 0.957, 0.965, 1.0)   // #F4F4F6
    )
    public static let actionInk = dynamic(
        light: (1.000, 1.000, 1.000, 1.0), // #FFFFFF
        dark: (0.043, 0.043, 0.051, 1.0)   // #0B0B0D
    )
    // Outgoing user chat bubble: charcoal in both modes so near-white stays reserved for primary CTAs in Dark.
    public static let userBubbleFill = dynamic(
        light: (0.110, 0.110, 0.133, 1.0), // #1C1C22
        dark: (0.157, 0.161, 0.200, 1.0)   // #282933
    )
    public static let userBubbleInk = Color.white
    public static let userBubbleBorder = dynamic(
        light: (0.000, 0.000, 0.000, 0.000),
        dark: (1.000, 1.000, 1.000, 0.140)
    )
    public static let disabledFill = dynamic(
        light: (0.922, 0.922, 0.914, 1.0), // #EBEBE9
        dark: (0.145, 0.145, 0.169, 1.0)   // #25252B
    )
    public static let disabledInk = dynamic(
        light: (0.431, 0.431, 0.463, 1.0), // #6E6E76
        dark: (0.443, 0.443, 0.478, 1.0)   // #71717A
    )

    // Adaptive semantic signals (all >= 4.5:1 on both Paper and Obsidian surfaces).
    public static let working = dynamic(
        light: (0.114, 0.373, 0.839, 1.0), // #1D5FD6
        dark: (0.376, 0.647, 0.980, 1.0)   // #60A5FA
    )
    public static let replied = dynamic(
        light: (0.082, 0.478, 0.290, 1.0), // #157A4A
        dark: (0.204, 0.827, 0.600, 1.0)   // #34D399
    )
    public static let attention = dynamic(
        light: (0.604, 0.243, 0.020, 1.0), // #9A3E05 (>6.2:1 on warm Paper & tinted badge)
        dark: (0.984, 0.749, 0.141, 1.0)   // #FBBF24
    )
    public static let danger = dynamic(
        light: (0.780, 0.180, 0.180, 1.0), // #C72E2E
        dark: (0.973, 0.443, 0.443, 1.0)   // #F87171
    )
    public static let dangerFill = dynamic(
        light: (0.780, 0.180, 0.180, 1.0), // #C72E2E
        dark: (0.725, 0.110, 0.110, 1.0)   // #B91C1C
    )
    public static let dangerInk = Color.white
    public static let offline = dynamic(
        light: (0.390, 0.390, 0.430, 1.0), // #63636E
        dark: (0.710, 0.710, 0.745, 1.0)   // #B5B5BE (clear restriction/status contrast on Obsidian)
    )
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
        ZStack {
            if pulsing {
                Circle()
                    .fill(color.opacity(0.24))
                    .frame(width: 14, height: 14)
                    .scaleEffect(!reduceMotion && pulse ? 1.25 : 0.85)
                    .opacity(!reduceMotion && pulse ? 0.35 : 0.8)
            }
            Circle()
                .fill(color)
                .frame(width: 8, height: 8)
        }
        .frame(width: 12, height: 12)
        .onAppear {
            if pulsing && !reduceMotion {
                withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) {
                    pulse = true
                }
            }
        }
    }
}

public struct PillBadge: View {
    public let text: String
    public let tint: Color
    public let systemImage: String?

    public init(_ text: String, tint: Color = SubstrateTheme.secondaryInk, systemImage: String? = nil) {
        self.text = text
        self.tint = tint
        self.systemImage = systemImage
    }

    public var body: some View {
        HStack(spacing: 4) {
            if let systemImage {
                Image(systemName: systemImage)
                    .font(.system(size: 9, weight: .semibold))
            }
            Text(text)
                .font(.caption.weight(.semibold))
        }
        .foregroundStyle(tint)
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .background(tint.opacity(0.13), in: Capsule())
        .overlay(Capsule().stroke(tint.opacity(0.18), lineWidth: 0.75))
    }
}

struct MonogramAvatar: View {
    let name: String
    let statusColor: Color
    let pulsing: Bool
    let showStatusDot: Bool

    init(name: String, statusColor: Color, pulsing: Bool, showStatusDot: Bool = true) {
        self.name = name
        self.statusColor = statusColor
        self.pulsing = pulsing
        self.showStatusDot = showStatusDot
    }

    private var initial: String {
        String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1)).uppercased()
    }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            Circle()
                .fill(SubstrateTheme.surfaceMuted)
                .frame(width: 38, height: 38)
                .overlay(
                    Text(initial.isEmpty ? "S" : initial)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(SubstrateTheme.ink)
                )
                .overlay(Circle().stroke(SubstrateTheme.hairline, lineWidth: 1))
            if showStatusDot {
                Circle()
                    .fill(statusColor)
                    .frame(width: 10, height: 10)
                    .overlay(Circle().stroke(SubstrateTheme.surface, lineWidth: 2))
                    .offset(x: 1, y: 1)
            }
        }
        .frame(width: 40, height: 40)
    }
}

struct SubstrateSectionHeader: View {
    let title: String
    let detail: String?

    init(_ title: String, detail: String? = nil) {
        self.title = title
        self.detail = detail
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(SubstrateTheme.secondaryInk)
            Spacer()
            if let detail {
                Text(detail)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(SubstrateTheme.secondaryInk)
            }
        }
        .padding(.horizontal, 2)
    }
}

struct SubstrateCardModifier: ViewModifier {
    let highlighted: Bool
    let cornerRadius: CGFloat
    @Environment(\.colorScheme) private var colorScheme

    func body(content: Content) -> some View {
        content
            .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .stroke(
                        highlighted
                            ? (colorScheme == .light ? SubstrateTheme.ink.opacity(0.45) : SubstrateTheme.ink.opacity(0.55))
                            : SubstrateTheme.hairline,
                        lineWidth: highlighted ? 1.25 : 1
                    )
            )
            .shadow(color: colorScheme == .light ? Color.black.opacity(0.03) : .clear, radius: 6, x: 0, y: 2)
    }
}

extension View {
    func substrateCard(highlighted: Bool = false, cornerRadius: CGFloat = 16) -> some View {
        modifier(SubstrateCardModifier(highlighted: highlighted, cornerRadius: cornerRadius))
    }
}

struct SubstratePrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(isEnabled ? SubstrateTheme.actionInk : SubstrateTheme.disabledInk)
            .frame(maxWidth: .infinity, minHeight: 44)
            .padding(.horizontal, 16)
            .background(
                isEnabled ? SubstrateTheme.actionFill : SubstrateTheme.disabledFill,
                in: RoundedRectangle(cornerRadius: 12, style: .continuous)
            )
            .scaleEffect(configuration.isPressed && isEnabled ? 0.985 : 1.0)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

struct SubstrateSecondaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.medium))
            .foregroundStyle(isEnabled ? SubstrateTheme.ink : SubstrateTheme.disabledInk)
            .frame(maxWidth: .infinity, minHeight: 44)
            .padding(.horizontal, 16)
            .background(
                SubstrateTheme.surfaceMuted,
                in: RoundedRectangle(cornerRadius: 12, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(SubstrateTheme.hairline, lineWidth: 1)
            )
            .scaleEffect(configuration.isPressed && isEnabled ? 0.985 : 1.0)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

struct SubstrateEmptyState: View {
    let systemImage: String
    let title: String
    let message: String
    let actionTitle: String?
    let action: (() -> Void)?

    init(
        systemImage: String,
        title: String,
        message: String,
        actionTitle: String? = nil,
        action: (() -> Void)? = nil
    ) {
        self.systemImage = systemImage
        self.title = title
        self.message = message
        self.actionTitle = actionTitle
        self.action = action
    }

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: systemImage)
                .font(.system(size: 24, weight: .medium))
                .foregroundStyle(SubstrateTheme.secondaryInk)
                .frame(width: 52, height: 52)
                .background(SubstrateTheme.surfaceMuted, in: Circle())
                .overlay(Circle().stroke(SubstrateTheme.hairline, lineWidth: 1))
            Text(title)
                .font(.headline)
                .foregroundStyle(SubstrateTheme.ink)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(SubstrateTheme.secondaryInk)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .buttonStyle(SubstrateSecondaryButtonStyle())
                    .frame(maxWidth: 240)
                    .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 24)
        .padding(.vertical, 36)
        .substrateCard()
    }
}

enum RelativeTimestamp {
    static func string(fromMillis ms: Int64) -> String {
        let seconds = max(0, Int(Date().timeIntervalSince1970) - Int(ms / 1000))
        if seconds < 60 { return "now" }
        let minutes = seconds / 60
        if minutes < 60 { return "\(minutes)m" }
        let hours = minutes / 60
        if hours < 24 { return "\(hours)h" }
        return "\(hours / 24)d"
    }
}
