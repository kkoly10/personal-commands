/** Generated from brand.tokens.json; do not edit. */
export const personalCommandsTokens = {
  "$schema": "https://design-tokens.github.io/community-group/format/",
  "brand": "Personal Commands",
  "version": "1.0.0",
  "meta": {
    "reference": "Approved PC monogram concept #2 and logo-system board",
    "tagline": "Your commands. A more capable you.",
    "logoUsage": "Keep wordmark and icon separate; icon/chevron for small sizes; gradients limited to marks, not body text."
  },
  "palette": {
    "navy": "#0F2D46",
    "charcoal": "#323F4A",
    "teal": "#138DA7",
    "tealBright": "#06B6D4",
    "tealDeep": "#087B93",
    "white": "#FFFFFF",
    "snow": "#F8FAFC",
    "mist": "#E9EFF3",
    "slate": "#536879",
    "night": "#0B1B28",
    "navySurface": "#142A3A",
    "borderDark": "#284153",
    "success": "#208262",
    "warning": "#B36B1E",
    "danger": "#C74949"
  },
  "light": {
    "canvas": "#F8FAFC",
    "surface": "#FFFFFF",
    "surfaceRaised": "#FFFFFF",
    "text": "#0F2D46",
    "textMuted": "#536879",
    "link": "#087B93",
    "primary": "#0F2D46",
    "primaryText": "#FFFFFF",
    "secondary": "#E9EFF3",
    "secondaryText": "#0F2D46",
    "accent": "#087B93",
    "accentText": "#FFFFFF",
    "accentSurface": "#E5F6F9",
    "border": "#D5E0E7",
    "divider": "#E2E9EF",
    "focus": "#087B93",
    "destructive": "#C74949"
  },
  "dark": {
    "canvas": "#0B1B28",
    "surface": "#142A3A",
    "surfaceRaised": "#1D3445",
    "text": "#F8FAFC",
    "textMuted": "#B0C0CA",
    "link": "#44C8DE",
    "primary": "#06B6D4",
    "primaryText": "#081D2B",
    "secondary": "#284153",
    "secondaryText": "#F8FAFC",
    "accent": "#44C8DE",
    "accentText": "#081D2B",
    "accentSurface": "#173B4C",
    "border": "#365266",
    "divider": "#284153",
    "focus": "#44C8DE",
    "destructive": "#FF8585"
  },
  "typography": {
    "family": "-apple-system, BlinkMacSystemFont, 'SF Pro Text', Inter, 'Segoe UI', Arial, sans-serif",
    "displayFamily": "-apple-system, BlinkMacSystemFont, 'SF Pro Display', Inter, 'Segoe UI', Arial, sans-serif",
    "monoFamily": "'SFMono-Regular', ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace",
    "sizes": {
      "xs": "0.75rem",
      "sm": "0.875rem",
      "base": "1rem",
      "md": "1.125rem",
      "lg": "1.25rem",
      "xl": "1.5rem",
      "2xl": "2rem",
      "3xl": "2.5rem",
      "4xl": "3.25rem"
    },
    "lineHeights": {
      "tight": 1.18,
      "normal": 1.5,
      "relaxed": 1.65
    },
    "weights": {
      "regular": 400,
      "medium": 500,
      "semibold": 600,
      "bold": 700
    }
  },
  "spacing": {
    "0": "0",
    "1": "0.25rem",
    "2": "0.5rem",
    "3": "0.75rem",
    "4": "1rem",
    "5": "1.25rem",
    "6": "1.5rem",
    "8": "2rem",
    "10": "2.5rem",
    "12": "3rem",
    "16": "4rem",
    "20": "5rem"
  },
  "radii": {
    "xs": "0.375rem",
    "sm": "0.625rem",
    "md": "0.875rem",
    "lg": "1.25rem",
    "xl": "1.75rem",
    "pill": "9999px"
  },
  "shadow": {
    "sm": "0 2px 10px rgba(11,27,40,0.07)",
    "md": "0 12px 35px rgba(11,27,40,0.11)",
    "xl": "0 24px 64px rgba(11,27,40,0.16)"
  },
  "motion": {
    "fast": "120ms",
    "normal": "180ms",
    "slow": "260ms",
    "easing": "cubic-bezier(0.2, 0.75, 0.3, 1)"
  },
  "icon": {
    "cornerRadiusFraction": 0.2197,
    "safeInsetFraction": 0.14,
    "minimumListingSize": 48,
    "minimumFullMonogramSize": 40,
    "smallSymbol": "chevron"
  }
} as const;
export type PersonalCommandsTheme = 'light' | 'dark';
