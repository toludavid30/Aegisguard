# Design System & Architecture Specification (`design.md`) — AegisGuard

> **Product:** AegisGuard — Non-Custodial Risk-Gated Trading Vault & Pay-Per-Audit Execution Protocol on Base  
> **Version:** 1.0.0  
> **Theme Palette:** Aqua Jade (`#74FFED`) • Midnight Abyss (`#171F44`) • Baby Pink (`#FEB1D1`)  
> **Architecture:** Dual-Polarity Editorial Landing + High-Precision DeFi Execution Terminal (`Base Sepolia` & `Base Mainnet`)

---

## 1. Design Philosophy & Visual Direction

AegisGuard bridges two worlds that rarely coexist cleanly: **institutional-grade cryptographic security** and **effortless, tactile editorial minimalism**. Rather than defaulting to cluttered, dark-mode-only terminal tropes with neon green/red clichés, AegisGuard establishes a **Dual-Polarity System**:

1. **Airy Editorial Canvas (`#F6F8FC` / `#FFFFFF`)**: Used across the landing narrative to create breathing room, architectural clarity, and effortless reading rhythm.
2. **Midnight Abyss Monoliths (`#171F44`)**: Deep oceanic indigo surfaces used for the preloader, interactive protocol bento cards, live telemetry panels, execution terminals, and the monumental editorial footer.
3. **Bioluminescent Semantic Signals (`#74FFED` Aqua Jade & `#FEB1D1` Baby Pink)**:
   * **Aqua Jade (`#74FFED`)** signifies verified cryptographic truth, clean cohort distribution, `NORMAL` macro regimes, active EIP-712 proofs, and passing smart-contract execution.
   * **Baby Pink (`#FEB1D1`)** signifies elevated volatility, `CASCADE_HALT` macro stress, concentrated sniper/dev cohorts, Go+ security warnings, and pending or halted agent audits.

### Core Experience Principles
* **Tactile & Fluid Motion:** Powered by **Lenis** smooth wheel interpolation, a rem-based viewport-adaptive grid, and critically-damped `requestAnimationFrame` spring physics.
* **Show, Don't Just Tell:** The hero section features a pointer-driven **Liquid X-Ray Canvas Reveal** that peels back the calm interface surface to expose real-time on-chain holder & liquidation telemetry underneath.
* **Zero-Ambiguity Safety Communication:** Every risk metric pairs color with explicit typography, numeric thresholds (basis points and USD), and geometric icons—never relying on color alone.
* **Fail-Closed Visual Honesty:** When an attestation expires, a threshold is breached, or a live Solidity revert is triggered, the UI surfaces the exact decoded custom error with surgical precision.

---

## 2. Color System & Contrast Tokens

### 2.1 Primary Anchor Palette

| Token Name | CSS Variable | Hex | RGB | Role & Semantic Meaning |
|---|---|---|---|---|
| **Midnight Abyss** | `--color-abyss` | `#171F44` | `23, 31, 68` | Primary dark surface, monolith cards, preloader, footer canvas, and high-contrast ink on light/luminous surfaces. |
| **Aqua Jade** | `--color-jade` | `#74FFED` | `116, 255, 237` | Verified attestation glow, safe cohort metrics, `NORMAL` regime badge, primary CTA highlights, progress fills. |
| **Baby Pink** | `--color-pink` | `#FEB1D1` | `254, 177, 209` | Risk alerts, sniper/dev concentration spikes, `CASCADE_HALT` regime, Go+ flags, pending MCP audit states. |

### 2.2 Extended Surface, Ink & Border Tokens

```css
:root {
  /* Core Brand Anchors */
  --abyss: #171F44;
  --abyss-deep: #0F1530;
  --abyss-elevated: #1F2957;
  --jade: #74FFED;
  --jade-dim: rgba(116, 255, 237, 0.16);
  --jade-glow: rgba(116, 255, 237, 0.35);
  --pink: #FEB1D1;
  --pink-dim: rgba(254, 177, 209, 0.18);
  --pink-glow: rgba(254, 177, 209, 0.35);

  /* Editorial Light Surfaces */
  --bg-canvas: #F6F8FC;
  --bg-pure: #FFFFFF;
  --surface-tint: #ECEFF7;
  --surface-tint-2: #DFE4F0;
  --line-hairline: #DCE1EE;

  /* Typography Ink Hierarchy */
  --ink-primary: #171F44;
  --ink-muted: #5C668A;
  --ink-subtle: #8E97B8;
  --ink-on-dark: #F6F8FC;
  --ink-on-dark-muted: rgba(246, 248, 252, 0.62);

  /* Signature Gradients */
  --grad-duotone: linear-gradient(135deg, #74FFED 0%, #FEB1D1 100%);
  --grad-abyss-sheen: linear-gradient(180deg, #1F2957 0%, #171F44 100%);
  --grad-hero-backdrop: linear-gradient(180deg, #EEF2FA 0%, #DCE3F2 100%);
  --grad-spectrum-bar: linear-gradient(90deg, #171F44 0%, #74FFED 38%, #FEB1D1 78%, #FFFFFF 100%);

  /* Geometry & Radii */
  --radius-pill: 9999px;
  --radius-card: 2rem;         /* 32px */
  --radius-card-sm: 1.25rem;   /* 20px */
  --radius-control: 0.875rem;  /* 14px */

  /* Layout Dimensions */
  --container-shell: 88rem;    /* 1408px */
  --text-watermark: 13rem;     /* 208px */
}
```

### 2.3 WCAG Contrast Invariants (Mandatory)
* **Never place `#FFFFFF` text on `#74FFED` or `#FEB1D1` backgrounds.** Both Aqua Jade and Baby Pink are high-luminance pastels ($L > 0.58$). Any text or icon rendered inside an Aqua Jade or Baby Pink badge, pill, or button **MUST** use `#171F44` (Midnight Abyss) ink, guaranteeing $> 9.7:1$ (WCAG AAA) contrast.
* **On `#171F44` Midnight Abyss surfaces**, `#74FFED` achieves a **$13.6:1$** contrast ratio and `#FEB1D1` achieves a **$9.8:1$** contrast ratio—both exceeding WCAG AAA standards for body and display text.

---

## 3. Typography & Rem-Based Adaptive Grid

### 3.1 Typeface Pairing
1. **Primary UI & Display Sans — `Onest` (`400`, `500`, `600`, `700`):** Clean geometric proportions with warm humanist curves for headlines, navigation, bento cards, and dApp controls.
2. **Telemetry & Cryptographic Monospace — `JetBrains Mono` (`400`, `500`):** Used with `font-variant-numeric: tabular-nums` for Ethereum addresses, basis points (`1500 bps`), USD liquidation figures, EIP-712 hashes, live timestamps, and the footer colophon.
3. **Monumental Footer Signature — `Instrument Serif` (`Italic`, `400`):** Used exclusively for the oversized edge-to-edge editorial `AegisGuard` signature wordmark and spectrum title in the footer, anchoring the gallery-grade aesthetic.

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@1&family=JetBrains+Mono:wght@400;500&family=Onest:wght@400;500;600;700&display=swap" rel="stylesheet">
```

### 3.2 Viewport-Proportional Adaptive Grid
Every spacing, radius, and typographic measurement is authored in `rem` relative to `FONT_BASE = 16px`, scaling smoothly across mobile, laptop, desktop, and 4K/5K monitors:

```css
html { font-size: 16px; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }

@media (max-width: 1920px) { html { font-size: 0.833333vw; } } /* 1920px design base */
@media (max-width: 1440px) { html { font-size: 1.111111vw; } } /* 1440px desktop base */
@media (max-width: 1024px) { html { font-size: 1.5625vw; } }   /* 1024px tablet base */
@media (max-width: 640px)  { html { font-size: 4.444444vw; } } /* 360px mobile base */
```

For ultra-wide displays (`window.innerWidth > 1920px`), runtime JavaScript applies damped proportional scaling ($\text{coef} = 0.6666$):

$$\text{size} = 16 - \frac{16 \times \left(\frac{1920 - W_{\text{viewport}}}{1920} \times 100 \times 0.6666\right)}{100}$$

```js
function applyAdaptiveGrid() {
  const FONT_BASE = 16, baseWidth = 1920, coef = 0.6666;
  const w = window.innerWidth;
  const widthReduction = ((baseWidth - w) / baseWidth) * 100;
  const size = FONT_BASE - (FONT_BASE * (widthReduction * coef)) / 100;
  if (size > FONT_BASE) {
    document.documentElement.style.fontSize = `${size}px`;
  } else {
    document.documentElement.style.removeProperty('font-size');
  }
}
applyAdaptiveGrid();
window.addEventListener('resize', applyAdaptiveGrid, { passive: true });
```

### 3.3 Typographic Scale

| Role | Size (`rem`) | Weight | Line Height | Letter Spacing | Font Family |
|---|---|---|---|---|---|
| **Hero Watermark** | `13rem` | `700` | `1.00` | `-0.03em` | `Onest` |
| **Footer Monumental Signature** | `clamp(5.5rem, 15.2vw, 15.5rem)` | `400` Italic | `0.82` | `-0.02em` | `Instrument Serif` |
| **Display H1 (Hero)** | `2.25rem` → `3.75rem` | `600` | `0.98` | `-0.025em` | `Onest` |
| **Section H2** | `2.25rem` → `3rem` | `600` | `1.05` | `-0.02em` | `Onest` |
| **Editorial Statement H2** | `1.5rem` → `1.875rem` | `500` | `1.35` | `-0.015em` | `Onest` |
| **Card Title H3** | `1.5rem` → `1.875rem` | `500` | `1.15` | `-0.01em` | `Onest` |
| **Body / UI Control** | `0.875rem` – `1rem` | `400` / `500` | `1.50` | `0` | `Onest` |
| **Micro Eyebrow / Badge** | `0.75rem` | `500` | `1.20` | `+0.05em` (Uppercase) | `Onest` / `JetBrains Mono` |

---

## 4. Motion Engine, Smooth Scrolling & Physics

### 4.1 Lenis Smooth-Scroll & Unified Scroll-Lock Model
All vertical scrolling is driven by **Lenis** (`smoothWheel: true`) synchronized to a single `requestAnimationFrame` loop. Overlays (Preloader, Full-Screen NavMenu, Policy/Request Modal, and the slide-out API Inspector Drawer) share a single deterministic scroll lock:

```js
import Lenis from 'lenis';

window.scrollTo(0, 0);
const lenis = new Lenis({ smoothWheel: true });
let scrollEnabled = true;

function raf(time) {
  lenis.raf(time);
  requestAnimationFrame(raf);
}
requestAnimationFrame(raf);

export function stopScroll() {
  scrollEnabled = false;
  lenis.stop();
  document.documentElement.style.position = 'relative';
  document.documentElement.style.overflow = 'hidden';
  document.documentElement.style.height = '100%';
}

export function startScroll() {
  scrollEnabled = true;
  document.documentElement.style.removeProperty('position');
  document.documentElement.style.removeProperty('overflow');
  document.documentElement.style.removeProperty('height');
  lenis.start();
}

export function scrollToSection(id) {
  if (id === 'top') {
    lenis.scrollTo(0, { duration: 1.1 });
    return;
  }
  const el = document.getElementById(id);
  if (!el) return;
  lenis.scrollTo(el, { offset: -24, duration: 1.0 });
}
```

### 4.2 Critically-Damped Spring Physics Presets
Interactive hovers, card lifts, carousel transitions, and overlay reveals are driven by a lightweight 2nd-order harmonic spring solver ($m = 1$):

$$a = k_{\text{tension}} \cdot (x_{\text{target}} - x) - c_{\text{friction}} \cdot v$$

| Interaction Target | Tension | Friction | Equivalent CSS Fallback | Behavior |
|---|---|---|---|---|
| **Preloader Curtain Exit** | `220` | `30` | `cubic-bezier(0.22, 1, 0.36, 1)` `700ms` | Slides `#171F44` panel upward (`0% → -100%`) |
| **Header & Hero Entrance** | `210` | `26` | `cubic-bezier(0.22, 1, 0.36, 1)` `700ms` | Staggered reveal gated on `ready === true` |
| **Interactive Pill & Badge Hover** | `320` | `18` | `cubic-bezier(0.2, 0.8, 0.2, 1)` `350ms` | Crisp tactile scale (`1 → 1.04`) on pointer devices |
| **Capability Row Fill & Shift** | `240` | `26` | `cubic-bezier(0.22, 1, 0.36, 1)` `450ms` | Floods row with `#ECEFF7` and shifts arrow `+5px` |
| **Bento Module Card Lift** | `260` | `22` | `cubic-bezier(0.22, 1, 0.36, 1)` `450ms` | `translateY(-8px) scale(1.012)` + corner arrow `45deg` |
| **Hero Telemetry Carousel** | `300` | `28` | `cubic-bezier(0.2, 0.8, 0.2, 1)` `380ms` | Directional vertical slide (`±14px`) + opacity crossfade |
| **Drawer & Modal Overlay** | `260` | `30` | `cubic-bezier(0.22, 1, 0.36, 1)` `420ms` | Backdrop blur `16px` + panel slide (`28px → 0`) |

> **Accessibility Invariant:** All pointer-driven hover springs disable automatically on touch viewports (`@media (hover: none)`), and all animations immediately collapse when `@media (prefers-reduced-motion: reduce)` is active.

### 4.3 Kinetic Text Reveal Modes
1. **Line Clip Reveal (Headlines):** Splits display headings into masked line spans (`overflow: hidden`). Inner spans animate `translateY(100% → 0%)` and `opacity(0 → 1)` with `cubic-bezier(0.215, 0.61, 0.355, 1)` (`900ms`, `lineStagger: 120ms`).
2. **Word Cascade Reveal (Editorial Mission Statement):** Splits prose into inline-block word tokens animating `translateY(24px → 0)` and `opacity(0 → 1)` with `cubic-bezier(0.165, 0.84, 0.44, 1)` (`700ms`, `wordStagger: 35ms`).

---

## 5. Custom Inline SVG Iconography

All icons inherit `currentColor` (`1em` base size) with crisp geometric stroke weights (`1.5px` – `2px`):

* **AegisMark (Brand Emblem, `viewBox="0 0 48 48"`):** A four-point cryptographic shield-spark symbolizing deterministic pre-trade interception:
  ```html
  <svg viewBox="0 0 48 48" width="1em" height="1em" fill="currentColor" aria-hidden="true">
    <path d="M24 2C26.4 15.2 31.8 20.6 45 24C31.8 27.4 26.4 32.8 24 46C21.6 32.8 16.2 27.4 3 24C16.2 20.6 21.6 15.2 24 2Z"/>
    <circle cx="24" cy="24" r="3.5" fill="#171F44"/>
  </svg>
  ```
* **ShieldCheck (`24x24`, stroke `1.75`):** `M12 2.5L4.5 5.8v6.1c0 5.1 3.2 9.8 7.5 11.6 4.3-1.8 7.5-6.5 7.5-11.6V5.8L12 2.5z` + `M9 12.2l2.1 2.1 4.2-4.3`
* **RadarPulse (`24x24`, stroke `1.6`):** Concentric target rings `<circle cx="12" cy="12" r="9"/>`, `<circle cx="12" cy="12" r="4.5"/>`, and filled `<circle cx="12" cy="12" r="1.8"/>`
* **ArrowRight (`24x24`, stroke `2`):** `M5 12h14M13 6l6 6-6 6`
* **ArrowUpRight (`24x24`, stroke `2`):** `M7 17L17 7M8 7h9v9`
* **MenuGrid (`24x24`, stroke `2`):** `M4 7h16M4 12h16M4 17h16`
* **CloseX (`24x24`, stroke `2`):** `M5 5l14 14M19 5L5 19`

---

## 6. Landing Page Blueprint (DOM Order & Section Specs)

```text
DOM Order:
[SkipLink] → [PageLoader] → [Header (Fixed Overlay)] → <main> {
  [1. Hero (#home — Liquid X-Ray Canvas Reveal)]
  [2. Mission Statement (#about — Word-Reveal Editorial)]
  [3. Manifesto Pill Band (Zero / Rugs / → / Verified)]
  [4. Core Intelligence Modules (#modules — 4 Midnight Abyss Cards)]
  [5. Execution Flows (#flows — 4 Hover-Fill Rows)]
  [6. Protocol Telemetry & Benchmarks (#stats — Midnight Abyss Count-Up Panel)]
  [7. Interactive Protocol Sandbox Preview (#terminal — Live Risk & Agent Preview)]
} → [8. Editorial Footer (Custom Spectrum & Monumental Wordmark Layout)]
  → [NavMenu Overlay] → [API Inspector Drawer] → [Policy / Quick-Start Modal]
```

### 6.0 PageLoader (Cryptographic Boot Curtain)
* **Container:** `position: fixed; inset: 0; z-index: 120; background: #171F44; color: #F6F8FC; border-radius: 0 0 2rem 2rem; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2rem;`
* **Center Lockup:** `[AegisMark 1.875rem color:#74FFED]` + **`AegisGuard`** (`1.875rem`, `font-weight: 600`), paired with subtitle *"Cryptographic pre-trade defense, verified on Base."* (`0.875rem`, `color: rgba(246, 248, 252, 0.58)`).
* **Progress Track:** `width: min(22rem, 72vw)`, `height: 1px` track (`rgba(116, 255, 237, 0.18)`) with inner fill `background: linear-gradient(90deg, #74FFED, #FEB1D1)`.
* **Counter & Timing:** Eased with `easeInOutCubic` over `FILL_MS = 1300ms`. Displays `INITIALIZING FIREWALL` on the left and tabular-nums zero-padded `000` → `100` (`color: #74FFED`) on the right. On `100`, slides upward (`translateY(0 → -100%)`), sets `ready = true`, calls `startScroll()`, and unmounts.

### 6.1 Header (Fixed Glass Navigation Bar)
* **Layout:** `position: fixed; inset-inline: 0; top: 0; z-index: 50;` `.shell` flex row (`padding: 1.25rem 2rem`).
* **Left — Brand Lockup:** `[AegisMark 1.25rem color:#74FFED inside #171F44 badge]` + **`AegisGuard`** (`font-weight: 600; color: #171F44`).
* **Center — Navigation Links (`lg+`):** `Radar` (`#home`), `Modules` (`#modules`), `Flows` (`#flows`), `Benchmarks` (`#stats`), `Live App` (`/swap`), `Inspector` (opens API Inspector Drawer with live badge count).
* **Right — Live Network Status Chip + Menu Trigger:**
  * **Status Chip (`md+`):** Frosted glass pill (`background: rgba(255, 255, 255, 0.68); backdrop-filter: blur(12px); border: 1px solid #DCE1EE; border-radius: 0.875rem; padding: 0.5rem 0.75rem`) displaying a pulsing `#74FFED` indicator dot (bordered in `#171F44`), **`Base Sepolia / Mainnet`**, `•`, and live UTC/local clock (`9:41am • 27 Nov, 2026`).
  * **Menu Button:** `border-radius: 0.875rem; background: #171F44; color: #74FFED; padding: 0.5rem 1rem; font-size: 0.75rem; font-weight: 500; text-transform: uppercase; letter-spacing: 0.05em` → `[MenuGrid] Menu`.

### 6.2 Hero (`#home` — Liquid X-Ray Canvas Reveal)
* **Container:** `position: relative; isolation: isolate; overflow: hidden; border-radius: 0 0 2rem 2rem; background: var(--grad-hero-backdrop);`
* **Signature Interactive Effect (`LiquidXRayReveal`):**
  * **Layer 0 (Base Surface):** Clean, serene architectural 3D/gradient light topography (`#EEF2FA` → `#DCE3F2`) overlaid with subtle geometric vault gridlines.
  * **Layer 1 (`<canvas>` X-Ray Telemetry Layer):** Moving the cursor paints a soft radial brush (`brushRadius = 143px`, `decay = 0.016`, `dpr = min(devicePixelRatio, 2)`, offscreen `destination-out` trail decay + `source-in` radial gradient stops `1 / 0.82 / 0` at `0 / 0.55 / 1`) that reveals a high-contrast `#171F44` Midnight Abyss cryptographic blueprint layer underneath—showing live simulated EIP-712 struct hashes, holder cohort bars (`#74FFED` vs `#FEB1D1`), and `CMCRiskVerifier.sol` opcodes!
* **Giant Watermark:** `AEGISGUARD` (`font-size: 13rem; font-weight: 700; color: rgba(23, 31, 68, 0.055); bottom: 6.5rem; position: absolute; inset-inline: 0; text-align: center; pointer-events: none`).
* **12-Column Asymmetric Grid (`lg:grid-cols-12`, `min-height: 100lvh`):**
  * **Left Column (`lg:span-7`):**
    * **Eyebrow:** Pulsing `#171F44` dot + **`On-Chain Pre-Trade Firewall • Powered by CoinMarketCap`**
    * **H1 (3-Line Kinetic Clip Reveal):**
      1. *"Trade on Base,"*
      2. *"shielded by live"*
      3. *"risk proofs."*
    * **Protocol Verification Strip:** `#171F44` pill badge with `#74FFED` shield icon + **`4 CMC Data Layers • 60s EIP-712 TTL • MCP-Powered Agents`**
    * **CTA Row:**
      * Primary Pill (`#171F44` fill, `#FFFFFF` text, `#74FFED` circular arrow badge): **"Launch Protected Vault"**
      * Secondary Pill (`1px solid #171F44` outline, `#171F44` text): **"Inspect Live Proof"** (opens API Inspector Drawer)
  * **Right Column (`lg:span-5`, `lg:items-end`):**
    * **Floating Telemetry Carousel Card (`HeroCard`):** Frosted card (`width: 19.5rem; border-radius: 1.25rem; background: rgba(255, 255, 255, 0.82); backdrop-filter: blur(14px); border: 1px solid #DCE1EE; padding: 0.5rem`).
      * Left tile: `6rem × 6rem` `#171F44` Midnight Abyss square containing `[AegisMark 2rem color:#74FFED]`.
      * Right panel: `#ECEFF7` rounded container cycling through 3 live protocol states with spring vertical slide (`{300, 28}`):
        1. `COHORTPULSE` — *"Dev + Sniper share capped at 15.0%."* (Accent dot: `#74FFED`)
        2. `CASCADEGUARD` — *"1h CEX Liquidations: $42.8M (NORMAL)."* (Accent dot: `#74FFED`)
        3. `AGENTGUARD MCP` — *"Agents read 5 allowlisted CoinMarketCap MCP tools, then spend only inside an onchain budget cap."* (Accent dot: `#FEB1D1`)
      * Interactive progress dashes (`#171F44` active, `#8E97B8` inactive) + prev/next circular buttons.
    * **Ecosystem & Stack Grid:** Label **`Verified Integrations`** above a 4-column grid of hover-spring badges: `CMC Pro v5`, `Base Chain`, `MCP Protocol`, `Go+ Security`, `EIP-712`, `Foundry`, `MCP Server`, `Aerodrome`.
* **Hero Bottom Status Bar:** Border-top `rgba(23, 31, 68, 0.12)` row: **`Base Sepolia & Mainnet`** (left) • **`Fail-Closed Solidity Enforcement`** (center) • **`Scroll to explore ↓`** (right).

### 6.3 Mission Statement (`#about` — Word-Reveal Editorial)
* **Surface:** `#FFFFFF` pure editorial canvas, 2-column grid (`1fr 1fr`, `padding-block: 7rem`).
* **Left Column:** Oversized subtle wireframe `RadarPulse` watermark (`20rem`, `color: rgba(23, 31, 68, 0.06)`), eyebrow **`The Protocol`**, and bottom callout: *"DEX smart contracts cannot see off-chain liquidation waves or sniper concentration—until now."*
* **Right Column:** Word-by-word kinetic reveal statement (`wordStagger: 35ms`):
  > **"AegisGuard turns live CoinMarketCap intelligence into "** *(in `#171F44`)* **"short-lived EIP-712 attestations that cryptographically revert unsafe swaps and cap rogue AI agents on Base."** *(in `#5C668A`)*
* **Bottom Action Row:** Links to `Contracts (Basescan)`, `CMC Endpoint Matrix`, and `GitHub Repo`, paired with an outline pill button **"Explore Architecture"**.

### 6.4 Manifesto Pill Band
* **Layout:** 4 equal horizontal pills (`flex-direction: row` on `sm+`, `height: 9.5rem`, `border-radius: 9999px`, `gap: 1rem`) with staggered entrance (`index * 120ms`) and spring hover scale (`1 → 1.03`):
  1. **`Zero`** — Soft tint pill (`background: #ECEFF7; color: #171F44`)
  2. **`Rugs`** — Luminous Aqua Jade → Baby Pink duotone gradient pill (`background: linear-gradient(135deg, #74FFED 0%, #FEB1D1 100%); color: #171F44; font-weight: 600`)
  3. **`→` (ArrowRight)** — Midnight Abyss pill (`background: #171F44; color: #74FFED`)
  4. **`Verified`** — Ghost outline pill (`background: rgba(23, 31, 68, 0.04); border: 1px solid #DCE1EE; color: #5C668A`)

### 6.5 Core Intelligence Modules (`#modules` — 4 Midnight Abyss Bento Cards)
* **Header:** Centered pill eyebrow **`Protocol Architecture`** + Line-reveal H2 **`Four layers of deterministic defense`**.
* **Grid:** 2-column (`md:grid-cols-2`), `gap: 1.5rem`. Each card (`min-height: 25rem; border-radius: 2rem; background: #171F44; color: #F6F8FC; padding: 2rem`) features a subtle `#74FFED` or `#FEB1D1` ambient radial corner glow, hover lift (`translateY(-8px) scale(1.012)`), a rotating `45deg` corner arrow pill (`#74FFED` fill with `#171F44` arrow), centered geometric emblem watermark, and bottom outline tag chips:
  1. **CohortPulse** (`MICRO TOKEN X-RAY • MODULE 01`) — *"Real-time DEX holder cohorts (`dev`, `sniper`, `whale`, `smart_money`), Go+ exploit scans, and Startup WebSocket velocity streams."* — Tags: `DEX Holders`, `Go+ Security`, `WS Stream` (Accent: `#74FFED`).
  2. **CascadeGuard** (`MACRO LIQUIDATION SHIELD • MODULE 02`) — *"Streams global CEX derivatives liquidations (`1h/4h/24h`) against Base DEX pool depth to halt swaps during cascade regimes."* — Tags: `v5 Liquidations`, `Shock Simulator`, `Slippage Cliff` (Accent: `#FEB1D1`).
  3. **AgentGuard** (`MCP AGENTS & ONCHAIN BUDGETS • MODULE 03`) — *"Agents read CoinMarketCap through an authenticated MCP server and a fixed tool allowlist, while `AgentBudgetGuard.sol` enforces hard spend caps onchain."* — Tags: `MCP Server`, `Tool Allowlist`, `Budget Caps` (Accent: `#74FFED`).
  4. **AegisGuardVault** (`SOLIDITY FIREWALL • MODULE 04`) — *"Non-custodial Base vault verifying 60-second EIP-712 attestations on-chain and reverting threshold breaches with typed custom errors."* — Tags: `CMCRiskVerifier`, `Custom Reverts`, `Non-Custodial` (Accent: `#FEB1D1`).

### 6.6 Execution Flows (`#flows` — 4 Interactive Hover-Fill Rows)
* **Header:** Eyebrow **`How It Works`** + Line-reveal H2 **`From raw telemetry to on-chain finality`**.
* **Rows:** Hairline-divided (`1px solid #DCE1EE`) interactive rows that flood with `#ECEFF7` and indent horizontally (`padding-left: 1.5rem → 2rem`) on hover while shifting the trailing `#171F44` circle badge (`#74FFED` icon) `+5px` right:
  * **`01` Configure On-Chain Circuit Breakers** — *"Set persistent max Dev+Sniper bps, Go+ block flags, and macro liquidation halts in `AegisGuardVault.sol`."*
  * **`02` Stream & Attest Live CMC Telemetry** — *"Backend relayer aggregates Startup REST/WebSocket feeds and signs a 60-second EIP-712 `RiskAttestation`."*
  * **`03` Cryptographic Pre-Trade Verification** — *"`CMCRiskVerifier.sol` validates signature, nonce, and freshness before a single wei reaches the DEX router."*
  * **`04` Autonomous MCP Agent Guardrails** — *"Agents audit a token through allowlisted CoinMarketCap MCP tools and trade strictly inside their `AgentBudgetGuard` session limits."*

### 6.7 Protocol Benchmarks (`#stats` — Midnight Abyss Count-Up Panel)
* **Container:** Rounded `2rem` `#171F44` Midnight Abyss monolith (`padding: 4rem`) inside `.shell`.
* **Header:** Eyebrow **`Verifiable Metrics`** (with `#74FFED` dot) + H2 **`Cryptographic proof, not passive charts.`**.
* **4-Column Count-Up Grid** (scroll-scrubbed from `start: "top bottom"` to `end: "center center"`):
  1. **`1.2s`** *(Aqua Jade `#74FFED`)* — *"P95 EIP-712 Risk Attestation Latency"*
  2. **`4`** *(Baby Pink `#FEB1D1`)* — *"Chained CoinMarketCap API & Stream Layers"*
  3. **`N`** *(Aqua Jade `#74FFED`)* — *"Allowlisted read-only MCP tools"* (N is `MCP_TOOL_ALLOWLIST.length`, currently 5; the live `tools/list` count is never hardcoded)
  4. **`100%`** *(Baby Pink `#FEB1D1`)* — *"Fail-Closed On-Chain Revert Coverage"*

---

## 7. Custom Editorial Footer Architecture

> **Layout Reference:** Modeled directly on the minimalist archival composition of `footer design 3.png`, adapted to AegisGuard's `#171F44` Midnight Abyss, `#74FFED` Aqua Jade, and `#FEB1D1` Baby Pink identity.

```text
+---------------------------------------------------------------------------------------------------+
|  [CTA Strip: "Ready to firewall your Base trades?" + "Launch Vault ↗" Pill + Compact Nav Links]   |
|---------------------------------------------------------------------------------------------------|
|                                                                                                   |
|  Cryptographic pre-trade defense — merging                  |=====●===| (Risk Spectrum Bar)       |
|  CoinMarketCap cohort intelligence, derivatives             |  Aqua Jade → Baby Pink → White    |
|  liquidation telemetry, and MCP agent audits                |                    Risk Spectrum    |
|  execution on Base.                                         |          CMC Telemetry • Base v1.0  |
|                                                                                                   |
|  © 2026 AegisGuard Protocol          ↑ back to top                                                |
|  Built with CMC • Base Network                                                                    |
|                                                                                                   |
|   █████╗ ███████╗ ██████╗ ██╗███████╗ ██████╗ ██╗   ██╗ █████╗ ██████╗ ██████╗                    |
|  ██╔══██╗██╔════╝██╔════╝ ██║██╔════╝██╔════╝ ██║   ██║██╔══██╗██╔══██╗██╔══██╗  (Monumental      |
|  ███████║█████╗  ██║  ███╗██║███████╗██║  ███╗██║   ██║███████║██████╔╝██║  ██║   Edge-to-Edge    |
|  ██╔══██║██╔══╝  ██║   ██║██║╚════██║██║   ██║██║   ██║██╔══██║██╔══██╗██║  ██║   Italic Serif    |
|  ██║  ██║███████╗╚██████╔╝██║███████║╚██████╔╝╚██████╔╝██║  ██║██║  ██║██████╔╝   Wordmark)       |
+---------------------------------------------------------------------------------------------------+
```

### 7.1 Structural & Visual Specification
* **Outer Shell:** `footer` (`position: relative; overflow: hidden; background: #171F44; color: #F6F8FC; border-radius: 2rem 2rem 0 0;`).
* **Top Conversion & Navigation Strip:**
  * Border-bottom `1px solid rgba(116, 255, 237, 0.14)`, `padding: 4rem 2rem 3rem`.
  * Left: Kinetic H2 *"Protect every swap on Base."* (`2.25rem`, `font-weight: 600`).
  * Right: Compact inline navigation links (`Risk Radar`, `Swap Terminal`, `AgentGuard`, `API Inspector`, `Basescan`, `GitHub`) + primary pill CTA **"Launch Vault ↗"** (`background: #74FFED; color: #171F44; font-weight: 600`).
* **Mid-Tier 3-Zone Editorial Row (`padding: 3.5rem 2rem 2.5rem`):**
  1. **Left Colophon Block (`max-width: 24rem`):**
     * Narrative paragraph (`font-family: 'JetBrains Mono', monospace; font-size: 0.78rem; line-height: 1.65; color: rgba(246, 248, 252, 0.74)`):
       *"Cryptographic pre-trade defense — merging CoinMarketCap cohort intelligence, derivatives liquidation telemetry, and MCP-powered agent audits on Base."*
     * Metadata stack (`margin-top: 1.5rem; display: flex; flex-direction: column; gap: 0.375rem; font-family: 'JetBrains Mono', monospace; font-size: 0.72rem; color: rgba(116, 255, 237, 0.72)`):
       * Line 1: `© 2026 AegisGuard Protocol`
       * Line 2: `Built with CMC • Base Sepolia & Mainnet`
  2. **Center Back-to-Top Anchor (`align-self: flex-end`):**
     * Interactive button triggering `scrollToSection('top')`: `font-family: 'JetBrains Mono', monospace; font-size: 0.75rem; letter-spacing: 0.04em; color: rgba(246, 248, 252, 0.68);` reading **`↑ back to top`**. On hover: color transitions to `#74FFED` and arrow translates `-3px` vertically via spring `{320, 20}`.
  3. **Right Risk Spectrum Calibration Bar (`align-self: center; text-align: right`):**
     * Reinterprets the horizontal color spectrum calibration widget from `footer design 3.png` as a live **Macro & Token Risk Spectrum Gauge**:
     * **Gradient Bar (`width: 11.5rem; height: 0.75rem; position: relative; margin-left: auto`):**
       `background: linear-gradient(90deg, #0F1530 0%, #74FFED 35%, #FEB1D1 75%, #FFFFFF 100%);` with a subtle `1px solid rgba(255, 255, 255, 0.2)` frame.
     * **Live Position Indicator Dot:** A `0.42rem` circular `#171F44` marker with a crisp `1.5px solid #FFFFFF` halo positioned dynamically along the bar based on current market stress (`left: 28%` during `NORMAL`, shifting toward `82%` during `CASCADE_HALT`).
     * **Caption Lockup (`margin-top: 0.5rem`):**
       * Primary Label: **`Risk Spectrum`** (`font-family: 'Instrument Serif', serif; font-style: italic; font-size: 1.05rem; color: #FFFFFF; letter-spacing: 0.01em`)
       * Sub-Caption: **`CMC Telemetry • Base v1.0`** (`font-family: 'JetBrains Mono', monospace; font-size: 0.7rem; color: rgba(246, 248, 252, 0.62)`)
* **Bottom Monumental Edge-to-Edge Wordmark:**
  * Full-bleed display typography (`width: 100%; text-align: center; user-select: none; pointer-events: none; margin-top: 1.5rem; margin-bottom: -1.1vw;`):
  * Text: **`AegisGuard`** rendered in `Instrument Serif` Italic (`font-size: clamp(5.5rem, 15.2vw, 15.5rem); font-weight: 400; line-height: 0.80; letter-spacing: -0.025em; color: #F6F8FC; opacity: 0.94;`) so the sweeping descenders of the lowercase **`g`** characters softly touch and bleed across the lower edge of the `#171F44` footer frame.

---

## 8. Interactive dApp Screens & Judge Tooling UI

To satisfy all functional requirements in `prd.md` and `rule.md`, the interactive dApp routes (`/radar`, `/swap`, `/agent`) share a unified `#171F44` Midnight Abyss / `#F6F8FC` high-contrast cockpit shell with persistent access to the **API Inspector Drawer**.

### 8.1 Screen 1: Risk Radar & On-Chain Policy Configurator (`/radar`)
* **Top Status Ribbon:**
  * Network switcher badge (`Base Sepolia` / `Base Mainnet` with 1-click `switchChain` prompt).
  * Live Macro Regime Pill:
    * `NORMAL` ($Q_{1\text{h}} < \$50\text{M}$): `#74FFED` Aqua Jade background, `#171F44` ink, ShieldCheck icon.
    * `ELEVATED` ($\$50\text{M} \le Q_{1\text{h}} < \$150\text{M}$): `#FEB1D1` Baby Pink outline, `#171F44` / `#F6F8FC` ink, RadarPulse icon.
    * `CASCADE_HALT` ($Q_{1\text{h}} \ge \$150\text{M}$): `#FEB1D1` Baby Pink solid fill, `#171F44` bold ink, Alert icon.
  * **API Inspector Drawer Trigger:** `#171F44` button with `#74FFED` live call counter badge (`API Trace • 6 calls`).
* **Token X-Ray Card (`CohortPulse`):**
  * Search input + curated judge preset pills (**`Preset A: Clean Blue-Chip Pool`** vs. **`Preset B: High-Risk Sniper Token`**).
  * **Composite Safety Score Radial Gauge ($S_{\text{token}} \in [0, 100]$):** `#74FFED` arc for scores $\ge 60$, transitioning to `#FEB1D1` for scores $< 60$.
  * **Stacked Horizontal Cohort Distribution Bar:** Proportional segments for `Smart Money` (`#74FFED`), `Whales` (`#5C668A`), `Retail` (`#DCE1EE`), `Snipers` (`#FEB1D1`), and `Dev` (`#FF7EB3` deep rose).
  * **Go+ Security Matrix:** Crisp 2×3 badge grid (`Honeypot`, `Mintable`, `Proxy`, `Sell Tax`, `Hidden Owner`, `LP Lock`) displaying explicit `PASS` (`#74FFED`) or `BLOCK` (`#FEB1D1`) text + icons.
* **Macro Cascade & Shock Simulator (`CascadeGuard`):**
  * 1h / 4h / 24h CEX liquidation bar visualization + interactive **BTC Drawdown & LP Contraction Slider ($\delta \in [0\%, 50\%]$)** calculating real-time Constant-Product Price Impact in `#74FFED` / `#FEB1D1`.
* **On-Chain Policy Editor (`AegisGuardVault.setPolicy`):**
  * Range sliders (`maxDevSniperBps`, `maxTop10Bps`, `minSafetyScore`, `maxMacroLiq1hUsd`, `maxSingleSwapUsd`) + toggle (`blockCriticalGoPlus`) + **"Save Policy On-Chain"** button.

### 8.2 Screen 2: Protected Swap Terminal & Live Revert Proof (`/swap`)
* **Swap Card (`USDC` / `ETH` → Target Base Token):**
  * Uses `bigint` formatting via `viem` (`parseUnits` / `formatUnits`) and displays `dataSourceChain: "base-mainnet"` alongside `executionChain: "base-sepolia"`.
* **Live Pre-Flight Policy Checklist:**
  * Side-by-side table comparing user's on-chain `RiskPolicy` thresholds against fresh CMC telemetry (`Dev+Sniper: 4.2% <= 15.0% PASS` in `#74FFED` vs. `Dev+Sniper: 28.4% > 15.0% BREACH` in `#FEB1D1`).
* **Judge Demonstrator Toggle — *"Bypass UI Pre-Check (Test Smart Contract Firewall)"*:**
  * Highlighted in a subtle `#FEB1D1` dashed border callout. When toggled on for a risky preset, the UI intentionally submits the signed EIP-712 attestation to `AegisGuardVault.executeProtectedSwap(...)` so judges witness a real Base Sepolia RPC revert.
* **5-State Transaction Lifecycle Bar:**
  * Displays deterministic progression: `idle` → `attesting (EIP-712)` → `awaiting_wallet` → `confirming_onchain` → `confirmed` (`#74FFED` Basescan receipt) or `reverted` (`#FEB1D1` alert card rendering decoded `viem` custom error, e.g., `DevSniperThresholdBreached(2840, 1500)`).

### 8.3 Screen 3: Agent Guardrails & MCP Call Ledger (`/agent`)
* **Agent Session Grant Card (`AgentBudgetGuard.sol`):**
  * Displays delegated agent address, session expiry countdown, single-tx cap, and a `#74FFED` progress bar of remaining USDC allowance with a 1-click **`Revoke Agent`** emergency button (`#FEB1D1`).
* **4-Stage MCP Handshake View:**
  * Rendered from the server's own traces after an audit; before a run every stage reads `Waiting` in Baby Pink, completed stages read `Done` in Aqua Jade, a stage that did not complete reads `Stopped`:
    1. `initialize and session` (protocol version, session id truncated or "none, the server is stateless", latency)
    2. `tools/list` (tool count on the server, the allowlisted tools present)
    3. `tools/call` (each tool with its sanitized arguments)
    4. `result` (calls made live vs. from cache, total latency, a `30s cache saved N calls` pill, an `Audit halted, no trade` pill when it stopped)
* **Reasoning Steps:** each step shows its tool name(s), latency and `cache hit` / `live call`. A `HALT` decision (missing or untrusted data) never trades, even with the override on.
* **Call Ledger:** `MCP calls: N live, M saved by cache · Audits remaining this hour: X of Y`. No payment figures anywhere.

### 8.4 Slide-Out API Inspector Drawer
* **Trigger & Geometry:** Accessible from every screen via top-right pill (`z-index: 115`, `width: min(38rem, 94vw)`, `#171F44` Midnight Abyss surface, `border-left: 1px solid rgba(116, 255, 237, 0.2)`).
* **Trace Entry Card:** Shows HTTP method (`GET` / `POST`), endpoint path (`/v1/dex/holders/tag_count`), auth badge (`Startup Key` in `#74FFED` or `MCP Key` in `#FEB1D1` with `#171F44` text), status `200 OK`, latency (`184ms`), `CACHE HIT / MISS` pill, and collapsible syntax-highlighted JSON payload with all API keys strictly redacted.

---

## 9. Responsive, Accessibility & Performance Standards

* **Breakpoints:** Mobile (`< 640px`), Tablet (`640px – 1024px`), Desktop (`1024px – 1920px`), Ultra-Wide (`> 1920px` via damped JS `applyAdaptiveGrid`).
* **Keyboard & Focus Management:** Every interactive button, drawer, and modal supports `Tab` navigation, `Escape` dismissal, focus trapping while open, and `:focus-visible { outline: 2px solid #74FFED; outline-offset: 2px; }`.
* **Canvas & Animation Efficiency:** `LiquidXRayReveal` halts its `requestAnimationFrame` loop automatically after `120` idle frames and clears offscreen buffers, maintaining `60fps` with near-zero idle CPU/GPU draw.